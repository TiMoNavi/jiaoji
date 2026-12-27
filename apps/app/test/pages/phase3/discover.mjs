// node --import tsx apps/app/test/pages/phase3/discover.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { eventId } from "../fixtures.mjs";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, sequence, shot, viewports } from "./capture.mjs";
import { discoveryExample, otherNeed, wireDiscovery } from "./discover-fixtures.mjs";

import { interruptedIntroduction } from "./discover-introduction.mjs";

const [directory, width = "both"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(width));
const folder = await outputFolder(directory);
const start = origin + "/discover?event=" + eventId + "&via=";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const dialog = (page) => page.locator("dialog[open]");
const card = (page) => page.getByRole("article", { name: "林禾", exact: true });
const avatar = (page) => card(page).locator('.jd-summary img[src*="?event_id="]');
const exact = (scope, text) => scope.getByText(text, { exact: true });
const teamRoute = (state) => "team&activity=" + state.board + "&team=" + state.teamId;
const query = (page) => new URL(page.url()).searchParams;

async function capture(page, name, selector) {
  const clipped = await page
    .locator(".jd,.jd-grid,.jd-card,.jd-direction,.jd-summary,.jd-dialog")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.className),
    );
  assert.deepEqual(clipped, [], "发现页有横向溢出");
  const label = "discover-" + name;
  const files = selector
    ? await sequence(page, folder, label, selector)
    : [await shot(page, folder, label)];
  console.info("发现页", files.join(" "));
}

async function locked(page, state) {
  const draft = state.test.event.home.profile.state === "draft";
  const via = draft ? teamRoute(state) + "&gap=0" : "discover&direction=interest&kind=person";
  await page.goto(start + via);
  await exact(page, "先发布画像，再用推荐").waitFor();
  const buttonName = draft ? "继续做画像" : "去完善画像";
  assert.equal(
    await link(page, buttonName).getAttribute("href"),
    "/chat?from=find&event=" + eventId + "&via=" + via,
  );
  assert.equal(await link(page, "先回活动，照常参加").getAttribute("href"), state.test.event.route);
  await capture(page, draft ? "team-draft" : "unpublished");
  assert.equal(state.queries.length + state.checks.length, 0);
  assert(
    !state.test.requests.some(
      (row) => row.path.includes("/match/") || row.path.endsWith("/activities"),
    ),
  );
}

async function unauthorized(page, state) {
  state.absent = state.test.event.home.profile.state === "empty";
  state.denied = !state.absent;
  if (state.absent) state.test.member["/api/events"].joined = [];
  await page.goto(start + "discover");
  const message = state.absent ? "活动不存在或尚未入场" : "请先加入这场活动";
  await exact(page, message).waitFor();
  await button(page, "重试").waitFor();
  assert.equal(await page.locator(".jd-summary,.jd-tools").count(), 0);
  assert.equal(state.queries.length + state.checks.length, 0);
  assert(state.failures.includes(state.absent ? 404 : 403));
  await capture(page, state.absent ? "not-admitted" : "forbidden");
}

async function details(page, state, source, review = false) {
  const before = state.checks.length;
  await card(page)
    .locator(source === "avatar" ? ".jd-summary img" : ".jd-reason")
    .click();
  const paper = dialog(page).locator(".profile-document");
  await paper.waitFor();
  assert(state.checks.length > before);
  const text = await paper.innerText();
  const facts = state.peer.facts;
  for (const expected of [
    "林禾",
    facts[0].data.headline,
    "转弯手环",
    "桥下的十分钟",
    facts.at(-1).data.description,
  ]) {
    assert(text.includes(expected), "画像缺少公开内容 " + expected);
  }
  assert(!text.includes(otherNeed));
  assert(!text.includes(state.needs.items[0].text));
  assert.equal(await paper.locator("#contact").count(), 0);
  assert.equal(await button(dialog(page), "想认识 TA").count(), Number(!review));
  await capture(
    page,
    "profile-" + source,
    source === "card" ? "dialog[open] .profile-document" : undefined,
  );
  await button(dialog(page), "回到发现").click();
  await dialog(page).waitFor({ state: "hidden" });
  return text;
}

async function browse(page, state) {
  await page.goto(start + "discover");
  await avatar(page).waitFor();
  await exact(card(page), "你们互补在哪").waitFor();
  const id = state.checks.at(-1);
  const reason = state.records.get(id).brief.reason;
  await exact(card(page), reason).waitFor();
  await capture(page, "feed", ".jd-wrap");
  assert.equal(await details(page, state, "card"), await details(page, state, "avatar"));
  assert(
    state.checks.every((value) => value === id),
    "两次打开都应复核同一条本场推荐",
  );
  await button(card(page), "已认识").click();
  await exact(page, "已标记认识，本场不再推荐。").waitFor();
  assert.deepEqual(state.reactions, [{ id, reaction: "known" }]);
  await capture(page, "known");
  await button(page, "换一批").click();
  await button(page, "人物").click();
  await exact(page, "这个方向暂时没有合适的结果").waitFor();
  assert.equal(await card(page).count(), 0);
}

async function filters(page, state) {
  await page.goto(start + "discover");
  await avatar(page).waitFor();
  const before = state.queries.length;
  for (const [name, kind, panel] of [
    ["队伍", "team", "team"],
    ["项目", "project", "board"],
    ["环节", "session", "schedule"],
    ["任务", "task", "tasks"],
  ]) {
    await button(page, name).click();
    const selected = page.locator(".jd-activity:visible a");
    await selected.waitFor();
    const item = state.cards.find((row) => row.kind === kind);
    const { activity_id, target_id } = item;
    const href = `${state.test.event.route}?activity=${activity_id}&target=${target_id}#${panel}`;
    assert.equal(await selected.getAttribute("href"), href);
    assert.equal(query(page).get("kind"), kind);
    if (kind === "project") await capture(page, "projects");
  }
  await button(page, "全部").click();
  assert.equal(state.queries.length, before);
  const direction = page.getByLabel("选择推荐方向");
  await direction.selectOption("interest");
  await exact(card(page), "你们的共同兴趣").waitFor();
  assert.equal(state.queries.at(-1).direction, "interest");
  await avatar(page).waitFor();
  await capture(page, "interest");
  await direction.selectOption(state.needs.items[0].id);
  await exact(card(page), "你们互补在哪").waitFor();
  assert.equal(state.queries.at(-1).direction, state.needs.items[0].id);
  await button(card(page), "暂不感兴趣").click();
  await exact(page, "已跳过这个方向下的人选。").waitFor();
  assert.equal(state.reactions.at(-1).reaction, "skip");
  await capture(page, "skip");
}

async function team(page, state) {
  await page.goto(start + teamRoute(state) + "&gap=0");
  await exact(page, "这个方向暂时没有合适的结果").waitFor();
  assert.equal(await link(page, "回到组队").getAttribute("href"), state.test.event.route + "#team");
  await capture(page, "team-empty");
  await page.getByLabel("选择队伍缺口").selectOption("1");
  await avatar(page).waitFor();
  assert.equal(query(page).get("gap"), "1");
  assert.equal(state.queries.at(-1).gap, "1");
  await capture(page, "team");
  await page.goto(start + "team");
  await avatar(page).waitFor();
  assert.equal(query(page).get("team"), state.teamId);
  assert.equal(query(page).get("activity"), state.board);
  assert(state.queries.every((item) => item.team));
}

async function history(page, state) {
  await page.goto(start + teamRoute(state));
  await exact(page, "本场活动已结束").waitFor();
  assert.equal(state.queries.length, 0);
  await capture(page, "ended");
  for (const via of ["discover", "history"]) {
    await page.goto(start + via);
    await exact(page, "本场回顾").waitFor();
    await avatar(page).waitFor();
    await exact(card(page), "曾经看过").waitFor();
    assert.equal(await page.locator(".jd-responses,.jd-direction").count(), 0);
    assert.equal(await button(page, "被推荐设置").count(), 0);
  }
  await capture(page, "history");
  await details(page, state, "review", true);
  await needs(page);
  await exact(dialog(page), "已过期").waitFor();
  await capture(page, "expired");
  assert.equal(await button(dialog(page), "写一条需要").count(), 0);
  assert.equal(state.reactions.length + state.edits.length, 0);
}

async function privateCard(page, state) {
  state.private = true;
  await page.goto(start + "discover");
  await avatar(page).waitFor();
  await exact(card(page), "能帮你什么").waitFor();
  const text = await card(page).innerText();
  assert(!text.includes(otherNeed) && !text.includes("也能帮到对方"));
  await capture(page, "private");
  await button(card(page), "想认识").click();
  await button(dialog(page), "查看我的画像").waitFor();
  assert.equal(state.reactions.at(-1).reaction, "interested");
  await dialog(page).locator("textarea").fill("想带路径草图来请教，方便一起看一下吗？");
  await button(dialog(page), "检查留言并继续").click();
  await button(dialog(page), "确认发送").waitFor();
  await capture(page, "introduce");
  await button(dialog(page), "返回修改").click();
  await button(dialog(page), "回到发现").click();
  assert(!state.test.requests.some((row) => row.path === "/api/contacts/requests"));
}

async function withdrawal(page, state) {
  await page.goto(start + "discover");
  await avatar(page).waitFor();
  state.revoked = true;
  await card(page).locator(".jd-reason").click();
  await page.getByText("这条推荐已失效").waitFor();
  assert(state.failures.includes(404));
  assert.equal(await page.locator(".jd-summary,dialog[open]").count(), 0);
  assert.doesNotMatch(await page.locator(".jd").innerText(), /林禾|标出容易走错的路口/);
  await capture(page, "revoked");
  await button(page, "刷新").click();
  await button(page, "人物").click();
  await exact(page, "这个方向暂时没有合适的结果").waitFor();
  assert.equal(await card(page).count(), 0);
}

async function settings(page, state) {
  state.paused = true;
  state.test.event.home.assistants = { people: false, activity: true };
  Object.assign(state.test.event.home.recommend, { via: "discover", action: "discover" });
  await page.goto(start + "discover");
  await page.getByText("暂时无法核对人物推荐设置").waitFor();
  assert.equal(await link(page, "对话找人").count(), 0);
  assert.equal(await card(page).count(), 0);
  await capture(page, "paused");
  state.paused = false;
  await button(page, "换一批").click();
  await avatar(page).waitFor();
  const toggle = dialog(page).getByRole("checkbox");
  const limit = dialog(page).getByRole("combobox");
  await button(page, "被推荐设置").click();
  await toggle.check();
  await limit.selectOption("2");
  await button(dialog(page), "保存设置").click();
  await dialog(page).waitFor({ state: "hidden" });
  await button(page, "被推荐设置").click();
  assert(await toggle.isChecked());
  assert.equal(await limit.inputValue(), "2");
  await capture(page, "privacy");
}

async function needs(page) {
  await page.getByRole("button", { name: /^我需要/ }).click();
  await dialog(page).locator(".jd-needs").waitFor();
}

async function save(page) {
  await button(dialog(page), "保存到本场").click();
  await dialog(page).waitFor({ state: "hidden" });
  await needs(page);
}

async function write(page, state) {
  const forum = state.test.event.home.template_id === "forum";
  await page.goto(start + "discover");
  await needs(page);
  await button(dialog(page), "写一条需要").click();
  const defaults = forum ? "只用于推荐" : "本场成员可见";
  assert.equal(await button(dialog(page), defaults).getAttribute("aria-pressed"), "true");
  const value = "想请人试走桥下的小路，看看岔口标得清不清楚。";
  await dialog(page).locator("textarea").fill(value);
  await capture(page, forum ? "forum-default" : "members-default");
  if (!forum) await button(dialog(page), "只用于推荐").click();
  await save(page);
  const item = state.needs.items.at(-1);
  assert.equal(item.visibility, "recommendation_only");
  assert.equal(item.text, value);
  assert(!decodeURIComponent(page.url()).includes(value));
  assert.equal(await dialog(page).locator(".jd-needs li").count(), 2);
  if (forum) return;
  await capture(page, "needs");
  const row = dialog(page).locator(".jd-needs li").last();
  await button(row, "编辑").click();
  await dialog(page).locator("textarea").fill("想找人帮我调整折页的排版。");
  await button(dialog(page), "本场成员可见").click();
  await save(page);
  assert.equal(item.visibility, "members");
  assert.equal(item.text, "想找人帮我调整折页的排版。");
  await capture(page, "edited");
  await button(row, "停止这条").click();
  await capture(page, "stop");
  await button(dialog(page), "确认停止").click();
  await needsAfterStop(page, state);
}

async function needsAfterStop(page, state) {
  await dialog(page).waitFor({ state: "hidden" });
  await needs(page);
  await exact(dialog(page), "已停止").waitFor();
  const item = state.needs.items.at(-1);
  assert.equal(item.status, "stopped");
  assert.equal(item.version, 3);
  assert.deepEqual(
    state.edits.map((row) => row.method),
    ["POST", "PATCH", "POST"],
  );
  assert.equal(await page.locator(".jd-direction option[value='" + item.id + "']").count(), 0);
  await capture(page, "stopped");
}

function checked(state, errors) {
  if (state.errors.length) throw state.errors[0];
  const requests = state.test.requests;
  assert(
    requests.some((row) => row.path === "/api/events" && row.signed),
    "未访问本机示例接口",
  );
  assert.deepEqual(
    requests.filter((row) => row.status >= 400),
    [],
  );
  const expected = [...state.failures];
  for (const message of errors) {
    const status = message.match(/^控制台错误 Failed to load resource:.*\b(403|404|503)\b/);
    const found = expected.indexOf(Number(status?.[1]));
    assert(found >= 0, message);
    expected.splice(found, 1);
  }
}

async function inspect(browser, fixtures, viewport, phase, run) {
  const state = await discoveryExample(phase);
  fixtures.use(state.test);
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: state.test.event.home.as_of,
  });
  try {
    await wireDiscovery(page, state);
    await run(page, state, capture);
    checked(state, errors);
  } catch (error) {
    console.error("发现页检查未通过", viewport.width, run.name, errors);
    throw state.errors[0] ?? error;
  } finally {
    await page.close();
  }
}

const cases = [
  [0, locked],
  [1, locked],
  [0, unauthorized],
  [2, unauthorized],
  [2, browse],
  [2, filters],
  [2, team],
  [2, privateCard],
  [2, interruptedIntroduction],
  [2, withdrawal],
  [2, settings],
  [2, write],
  ["forum", write],
  [4, history],
];
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const viewport of viewports) {
      if (width !== "both" && width !== String(viewport.width)) continue;
      for (const [phase, run] of cases) await inspect(browser, fixtures, viewport, phase, run);
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
