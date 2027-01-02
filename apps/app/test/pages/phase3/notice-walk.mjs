// node --import tsx apps/app/test/pages/phase3/notice-walk.mjs <仓库外目录>
// 使用本机示例接口，两个虚构成员分别登录。每个屏宽独立生成通知、申请和处理结果。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { NotificationOpen, NotificationPage, NotificationSummary } from "@jiaoji/schema";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { fixture, id, note } from "./activity-fixtures.mjs";
import { accountFor } from "./profiles.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const titles = {
  schedule: "活动日程有调整",
  team_request: "你收到了一条入队申请",
  team_result: "你的入队申请有更新",
};
const expired = "这条通知的内容已失效，请回活动查看最新信息。";
const application = id(501);
const sessionTitle = "触觉导航手环试戴";
const notification = (page, kind) =>
  page.locator(".mh-news-item").filter({ hasText: titles[kind] });

function person(kind) {
  const account = accountFor(kind);
  return { user_id: account.id, display_name: account.display_name };
}

function newSchedule(agenda) {
  const session = {
    ...agenda.config.items[0],
    id: id(502),
    title: sessionTitle,
    track: "硬件工作坊",
    location: "二楼 C 厅",
    starts_at: "2031-09-16T05:40:00Z",
    ends_at: "2031-09-16T06:20:00Z",
    description: "开始时间改到 13:40，请带上手环原型到二楼 C 厅集合。",
  };
  return {
    ...agenda,
    id: id(503),
    title: "导览原型工作坊",
    version: 2,
    config: { items: [session] },
    data: { favorites: [session.id], conflicts: [] },
  };
}

function newTeam(group) {
  const captain = person("simple");
  return {
    ...group,
    id: id(504),
    name: "路标队",
    leader_id: captain.user_id,
    members: [captain],
    recruiting: "给第一次来展厅的朋友做一条无障碍路线。",
    applicants: [{ ...person("rich"), note, application_id: application }],
  };
}

function installNotices(state, kinds) {
  const { home } = state.test.event;
  state.rows = kinds.map((kind, index) => {
    const row = {
      id: id(510 + index),
      kind,
      title: titles[kind],
      occurred_at: new Date(Date.parse(home.as_of) - (index + 1) * 180000).toISOString(),
      read_at: null,
    };
    const target = {
      event_id: home.event_id,
      kind,
      target_id: kind === "schedule" ? state.schedule.id : application,
      version: kind === "team_request" ? 1 : 2,
    };
    const path = state.inbox + "/" + row.id + "/open";
    state.test.member[path] = NotificationOpen.parse({ status: "available", target });
    return row;
  });
  updateList(state);
}

function updateList({ rows, test, inbox }) {
  const unread_count = rows.filter((item) => !item.read_at).length;
  test.event.home.notifications = NotificationSummary.parse({
    unread_count,
    items: rows.slice(0, 2),
  });
  test.member[inbox] = NotificationPage.parse({ unread_count, items: rows, next_cursor: null });
}

async function scenario(approved) {
  const test = fixtureFor(await eventFor(2), approved ? "rich" : "simple");
  const { home } = test.event;
  const { list, team, group, agenda, root } = fixture(home);
  const schedule = newSchedule(agenda);
  const target = approved ? structuredClone(approved) : newTeam(group);
  if (approved) {
    delete target.applicants;
    target.my_application = { id: application, status: "accepted" };
  }
  const board = {
    ...team,
    id: id(505),
    title: "导览原型组队",
    data: { teams: [target], my_team_id: target.id, applied: [] },
  };
  list.items.push(schedule, board);
  test.member[root] = list;
  const inbox = "/api/events/" + home.event_id + "/notifications";
  const state = { test, root, inbox, schedule, board, target, agenda, team };
  installNotices(state, approved ? ["team_result"] : ["schedule", "team_request"]);
  return state;
}

function markRead(state, path) {
  const { test, inbox, rows } = state;
  const row = rows.find((item) => path === inbox + "/" + item.id + "/read");
  assert(row && !row.read_at);
  const opened = inbox + "/" + row.id + "/open";
  assert(test.requests.some((call) => call.signed && call.path === opened && call.status === 200));
  row.read_at = test.event.home.as_of;
  updateList(state);
}

function approve(state, body) {
  const { target, rows, inbox, test } = state;
  const applicant = person("rich");
  assert.equal(body.action, "accept");
  assert.match(body.request_id, /^[0-9a-f-]{36}$/u);
  assert.deepEqual(body.input, {
    team_id: target.id,
    user_id: applicant.user_id,
    application_id: application,
  });
  assert.equal(target.applicants.length, 1);
  target.applicants = [];
  target.members.push(applicant);
  target.remaining = 0;
  target.recruitment_open = false;
  const request = rows.find((row) => row.kind === "team_request");
  assert(request.read_at);
  test.member[inbox + "/" + request.id + "/open"] = NotificationOpen.parse({
    status: "expired",
    message: expired,
  });
}

async function writes(page, state) {
  await page.route(origin + state.inbox + "/*/read", async (route) => {
    const request = route.request();
    assert.equal(request.method(), "POST");
    markRead(state, new URL(request.url()).pathname);
    await route.fulfill({ status: 204 });
  });
  await page.route(origin + state.root + "/*/actions", async (route) => {
    const request = route.request();
    assert.equal(request.method(), "POST");
    assert.equal(new URL(request.url()).pathname, state.root + "/" + state.board.id + "/actions");
    approve(state, request.postDataJSON());
    await route.fulfill({ json: state.board });
  });
}

async function picture({ page, folder }, name, target) {
  await target.waitFor();
  await target.scrollIntoViewIfNeeded();
  assert.doesNotMatch(await page.locator("body").innerText(), /localhost|127\.0\.0\.1|[a-z]:\\/iu);
  const file = await shot(page, folder, "notice-" + name);
  console.info("通知走查通过", file);
}

async function start({ state, page }, staleBoard, staleTarget) {
  const path = origin + state.test.event.route;
  await page.goto(path + "?activity=" + staleBoard + "&target=" + staleTarget);
  await page.locator(".mh-guide").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("activity"), staleBoard);
}

async function back(page) {
  await button(page.locator(".mh-subpage > header"), "活动主页").click();
  await page.locator(".mh-guide").waitFor();
  const url = new URL(page.url());
  assert.equal(url.hash, "");
  for (const key of ["activity", "target", "notice", "notice_event", "notice_version"])
    assert(!url.searchParams.has(key));
}

async function selected({ page, state }, board, kind) {
  await page.getByRole("heading", { name: board.title, exact: true }).waitFor();
  const picker = page.getByLabel("切换板块");
  assert.equal(await picker.inputValue(), board.id);
  assert.equal(await picker.evaluate((node) => node.selectedIndex), 1);
  const url = new URL(page.url());
  assert.equal(url.hash, "#" + board.kind);
  assert.equal(url.searchParams.get("notice_event"), state.test.event.home.event_id);
  assert.equal(url.searchParams.get("notice"), kind);
  const schedule = kind === "schedule";
  assert.equal(url.searchParams.get("activity"), schedule ? board.id : null);
  assert.equal(url.searchParams.get("target"), schedule ? null : application);
}

async function schedule(ctx) {
  const { state, page } = ctx;
  await start(ctx, state.agenda.id, state.agenda.config.items[0].id);
  await notification(page, "schedule").click();
  await selected(ctx, state.schedule, "schedule");
  const entry = button(page, "收藏 " + sessionTitle);
  assert.equal(await entry.getAttribute("aria-pressed"), "true");
  assert.equal(
    await page.getByText(state.agenda.config.items[0].title, { exact: true }).count(),
    0,
  );
  await picture(ctx, "schedule", entry);
  await back(page);
  await button(page, "全部通知").click();
  await page.getByText("1 条未读", { exact: true }).waitFor();
  assert.match(await notification(page, "schedule").getAttribute("aria-label"), /^已读，/);
  const unread = notification(page, "team_request");
  assert.match(await unread.getAttribute("aria-label"), /^未读，/);
  await picture(ctx, "list", unread);
}

async function request(ctx) {
  const { state, page } = ctx;
  await notification(page, "team_request").click();
  await selected(ctx, state.board, "team_request");
  const selector = '[data-ac-target="' + application + '"]';
  await page.locator(selector + ":focus").waitFor();
  const row = page.locator(selector);
  await row.getByText(note, { exact: true }).waitFor();
  assert(await button(row, "拒绝").isEnabled());
  await picture(ctx, "request", button(row, "同意入队"));
  await button(row, "同意入队").click();
  const saved = page.getByText("已同意入队", { exact: true });
  await saved.waitFor();
  await page.locator(".ac-meta").filter({ hasText: "已满员" }).waitFor();
  await page
    .locator(".ac-members")
    .filter({ hasText: person("rich").display_name })
    .waitFor();
  assert.equal(await button(page, "同意入队").count(), 0);
  assert.equal(new URL(page.url()).searchParams.get("activity"), state.board.id);
  assert.equal(await page.getByLabel("切换板块").inputValue(), state.board.id);
  await picture(ctx, "approved", saved);
}

async function stale(ctx) {
  const { state, page } = ctx;
  await back(page);
  await button(page, "全部通知").click();
  await page.getByText("全部已读", { exact: true }).waitFor();
  const loads = () => state.test.requests.filter((row) => row.path === state.root).length;
  const before = loads();
  await notification(page, "team_request").click();
  const notice = page.getByText(expired, { exact: true });
  await notice.waitFor();
  assert.equal(new URL(page.url()).hash, "#news");
  assert.equal(loads(), before);
  assert.equal(await page.locator(".ac-member").count(), 0);
  await picture(ctx, "expired", notice);
  // 通知核验刚通过，读取板块列表时原日程已关闭。第一份日程仍开放。
  state.schedule.open = false;
  await notification(page, "schedule").click();
  const closed = page.getByText(/原日程已变更或暂不可见，请返回活动主页/);
  await closed.waitFor();
  assert(loads() > before);
  assert.equal(await page.locator(".ac-schedule,.ac-picker,.ac-intro").count(), 0);
  await picture(ctx, "closed", closed);
  await back(page);
}

async function result(ctx) {
  const { page, state } = ctx;
  await start(ctx, state.team.id, state.team.data.teams[0].id);
  await notification(page, "team_result").click();
  await selected(ctx, state.board, "team_result");
  const status = page.locator('[data-ac-target="' + application + '"]:focus');
  await status.waitFor();
  assert.equal(await status.innerText(), "入队申请已通过。");
  const own = page.locator('.ac-card[data-mine="true"]');
  await own.getByText(state.target.name, { exact: true }).waitFor();
  const members = await own.locator(".ac-members").innerText();
  assert(members.includes(person("rich").display_name));
  assert(members.includes(person("simple").display_name + "（队长）"));
  assert.equal(await own.locator(".ac-applicants").count(), 0);
  assert.equal(await button(own, "编辑招募").count(), 0);
  await picture(ctx, "result", status);
  await page.goBack();
  await page.locator(".mh-guide").waitFor();
  await page.goForward();
  await selected(ctx, state.board, "team_result");
  await status.waitFor();
}

async function walk(browser, fixtures, viewport, folder, approved) {
  const state = await scenario(approved);
  fixtures.use(state.test);
  await withReview(browser, viewport, state.test, true, async (page) => {
    await writes(page, state);
    const ctx = { page, state, folder };
    if (approved) await result(ctx);
    else {
      await schedule(ctx);
      await request(ctx);
      await stale(ctx);
    }
    assert(state.rows.every((row) => row.read_at));
    assert(state.test.requests.some((call) => call.path === state.root && call.signed));
  });
  return state.target;
}

async function main() {
  const folder = await outputFolder(process.argv[2]);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        const approved = await walk(browser, fixtures, viewport, folder);
        await walk(browser, fixtures, viewport, folder, approved);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

await main();
