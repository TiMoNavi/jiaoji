// node --import tsx apps/app/test/pages/phase3/activities.mjs <仓库外目录>
// 核对会员页面的七类现场板块。服务响应和角色变动均为虚构样例，不替代服务联调。
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { fixture, id, intercept, leader, member, when, note } from "./activity-fixtures.mjs";

const button = (parent, name) => parent.getByRole("button", { name, exact: true });
const section = (page, n) => page.locator('[data-ac-target="' + id(n) + '"]');
const see = (page, text) => page.locator(".ac-member").getByText(text).first().waitFor();
async function open(ctx, kind, query = "") {
  const { page, event } = ctx;
  const destination = origin + event.route + query + "#" + kind;
  if (page.url() === destination) await page.reload();
  else await page.goto(destination);
  await page.locator(".ac-intro").waitFor();
}
async function browse(ctx) {
  const { page, state, save } = ctx;
  await open(ctx, "board");
  await see(page, "去组队");
  assert.equal(await button(page, "提交作品").count(), 0);
  await save("need-team");
  await page.getByLabel("切换板块").selectOption(state.solo.id);
  await button(page, "提交作品").waitFor();
  await save("solo");
  await button(page, "提交作品").click();
  await page.getByLabel("作品名称").fill("随身手绘图");
  await button(page.locator(".ac-form"), "提交作品").click();
  await see(page, "我的作品");
  await save("solo-submitted");
  await open(ctx, "team");
  const primary = button(page, "建一支队伍");
  const paint = await primary.evaluate((element) => {
    const { backgroundColor, color } = getComputedStyle(element);
    return { backgroundColor, color };
  });
  assert.notEqual(paint.backgroundColor, "rgba(0, 0, 0, 0)");
  assert.notEqual(paint.color, paint.backgroundColor);
  await button(page, "申请加入").click();
  await page.getByLabel(/的留言/).fill(note);
  await save("apply");
  await button(page, "发送申请").click();
  await button(page, "撤回申请").waitFor();
  await save("pending");
  await button(page, "撤回申请").click();
  await button(page, "申请加入").waitFor();
}

async function createTeam(ctx) {
  const { page, state, save } = ctx;
  state.team.data.teams = [];
  await open(ctx, "team");
  await button(page, "建一支队伍").click();
  await page.getByLabel("队名").fill("折线队");
  await page.getByLabel("招募说明").fill("做一张第一次来展厅也能看懂的地图。");
  await page.getByLabel(/缺口/).fill("路线设计、现场试走");
  await save("create");
  state.team.data.teams = [state.group];
  await button(page, "确认建队").click();
  await see(page, "我的队伍");
}

async function approval(ctx) {
  const { page, state, save } = ctx;
  state.team.data.my_team_id = state.group.id;
  state.group.applicants = [{ ...member, note, application_id: id(9) }];
  await open(ctx, "team");
  const link = await page.getByRole("link", { name: "按缺口找队友" }).getAttribute("href");
  assert.equal(
    link,
    "/discover?event=" +
      ctx.event.home.event_id +
      "&via=team&activity=" +
      state.team.id +
      "&team=" +
      state.group.id,
  );
  await save("approve");
  await button(page, "同意入队").click();
  await see(page, /已满员/);
  assert.equal(await page.getByRole("link", { name: "按缺口找队友" }).count(), 0);
  await save("full");
}
async function submit(ctx) {
  const { page, save } = ctx;
  await open(ctx, "board");
  await button(page, "提交作品").click();
  const form = page.locator(".ac-form");
  await form.getByLabel("作品名称").fill("折线地图");
  await form.getByLabel("作品简介").fill("标出展厅里最容易走错的三个转角，让每一步都有明确方向。");
  const gaps = form.getByLabel(/缺口/);
  await gaps.fill("这个缺口说明超长".repeat(5));
  assert.equal(await button(form, "提交作品").isDisabled(), true);
  await gaps.fill("两位试走者、海报排版、两位试走者");
  await save("submit");
  await button(form, "提交作品").click();
  await section(page, 7).waitFor();
  await save("project");
}

async function attachment(ctx) {
  const { page, save, state } = ctx;
  const file = { name: "导览说明.txt", mimeType: "text/plain", buffer: Buffer.from("路线图说明") };
  await page.locator(".ac-file-input input").setInputFiles(file);
  const failed = page.getByRole("button", { name: /重新上传/ });
  await failed.waitFor();
  assert.equal(await button(page, file.name).count(), 0);
  await failed.scrollIntoViewIfNeeded();
  await save("failed-upload");
  await failed.click();
  const retry = page.getByRole("button", { name: /重试检查/ });
  await retry.waitFor();
  assert.equal(await button(page, file.name).count(), 0);
  await retry.scrollIntoViewIfNeeded();
  await save("retry");
  await retry.click();
  await button(page, file.name).waitFor();
  assert.equal(state.ticket, 2);
  assert.equal(state.attempts, 2);
  await save("attachment");
}
function projects({ projects, contest }) {
  const other = { id: id(6), title: "纸上车站", by: "纸桥队", track: "设计", mine: false };
  const mine = { id: id(7), title: "折线地图", by: "折线队", track: "设计", mine: true };
  contest.data.entries = [other, mine];
  projects.data.entries.push({
    ...other,
    updated_at: when,
    gaps: ["公交换乘体验"],
    summary: "把城市换乘信息折进一张随身小地图。",
    url: "",
    members: [leader],
    team_id: id(40),
  });
}
async function score(ctx) {
  const { page, state, save } = ctx;
  projects(state);
  await open(ctx, "contest");
  const target = section(page, 6);
  assert.equal(await section(page, 7).getByRole("button", { name: "投一票" }).count(), 0);
  const score = button(target, "提交评分");
  const inputs = target.locator("input[type=number]");
  await inputs.nth(0).fill("8");
  assert.equal(await score.isDisabled(), true);
  await inputs.nth(1).fill("11");
  assert.equal(await score.isDisabled(), true);
  await inputs.nth(1).fill("0");
  await save("score");
  await score.click();
  await see(page, /已评分 · 8 分/);
  await button(target, "投一票").click();
  await button(target, "已投，撤回").waitFor();
  await save("voted");
  await button(target, "已投，撤回").click();
  await button(target, "投一票").waitFor();
}

async function results(ctx) {
  const { page, state, save } = ctx;
  const { data } = state.contest;
  data.published_at = when;
  data.results = data.entries.map((entry, index) => ({
    entry_id: entry.id,
    title: entry.title,
    track: entry.track,
    by: entry.by,
    score: 8 - index,
    rank: index + 1,
    judged_by: 2,
    votes: 12 - index,
  }));
  await open(ctx, "contest");
  await see(page, "第 1 名");
  assert.equal(await page.locator(".ac-score").count(), 0);
  await save("results");
}
async function schedule(ctx) {
  const { page, save } = ctx;
  await open(ctx, "schedule");
  await button(page, "收藏 开放地图分享").press("Enter");
  await see(page, /收藏的环节时间有重叠/);
  await button(page, "我的收藏").click();
  await save("schedule");
  await open(ctx, "checkin");
  await see(page, /工作人员补签/);
  assert.equal(await page.getByRole("link", { name: "打开签到大屏" }).count(), 0);
  await save("checkin");
}
async function play(ctx) {
  const { page, state, save } = ctx;
  await open(ctx, "lottery");
  await see(page, /还需完成 2 项/);
  await save("ineligible");
  await open(ctx, "tasks");
  await button(page, "确认打卡").click();
  await see(page, "打卡成功");
  await page.getByLabel(/的口令/).fill("蓝桥");
  await save("tasks");
  await button(page, "提交口令").click();
  await section(page, 14).getByText("已完成").waitFor();
  await save("completed");
  state.lottery.config.opens_at = null;
  state.lottery.data = {
    eligible: true,
    eligibility_reasons: [],
    winners: [{ prize_id: id(16), user_id: id(30), name: "唐叶" }],
  };
  await open(ctx, "lottery");
  await see(page, "唐叶");
  await save("lottery");
}
async function closed(ctx) {
  const { page, state, save } = ctx;
  state.team.config.closes_at = when;
  await open(ctx, "team", "?activity=" + state.team.id + "&target=" + state.group.id);
  await see(page, "已截止");
  await page.locator("[data-ac-target]:focus").waitFor();
  assert.equal(await button(page, "编辑招募").count(), 0);
  await save("closed");
  state.projects.config.opens_at = "2031-09-16T06:00:00Z";
  await open(ctx, "board");
  await see(page, "未开始");
  assert.equal(await button(page, "修改作品").count(), 0);
  await save("upcoming");
}

async function hiddenTeam(ctx) {
  const { page, state, event, save } = ctx;
  state.team.open = false;
  state.group.hidden = true;
  await open(ctx, "live", "?target=" + state.group.id);
  const selector = page.locator(".ac-picker option");
  assert((await selector.count()) > 1);
  assert(
    !(await selector.allTextContents()).some(
      (label) => label.includes("撤下") || label.includes(state.team.title),
    ),
  );
  await page.goto(origin + event.route + "?activity=" + state.team.id + "#team");
  await see(page, "队伍招募已撤下");
  const region = page.locator(".ac-member");
  assert.equal(await region.getByRole("button").count(), 1);
  assert(!/折线队|顾言|林禾|举报|路线设计|按缺口找队友/.test(await region.innerText()));
  await save("hidden");
  await button(region, "退出队伍").click();
  await button(region, "确认退出队伍").click();
  await see(page, /这里暂未开放/);
}

async function access(ctx) {
  const { page, state, event, save } = ctx;
  const gate = Promise.withResolvers();
  state.waiting = gate.promise;
  try {
    await page.goto(origin + event.route + "?activity=" + state.projects.id + "#board");
    await see(page, "正在读取现场安排…");
    await save("loading");
  } finally {
    state.waiting = null;
    gate.resolve();
  }
  await section(page, 7).waitFor();
  state.denied = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await see(page, "已无本场活动访问权限。");
  assert.equal(await section(page, 7).count(), 0);
  assert.equal(await button(page, "导览说明.txt").count(), 0);
  await save("permission");
  state.denied = false;
  await button(page, "重新加载").click();
  await section(page, 7).waitFor();
}

export async function exerciseActivities(page, event, folder) {
  const state = fixture(event.home);
  await intercept(page, state);
  const save = (name) => shot(page, folder, "activities-" + name);
  const ctx = { page, state, event, save };
  for (const test of [
    browse,
    createTeam,
    approval,
    submit,
    attachment,
    score,
    results,
    schedule,
    play,
    closed,
    hiddenTeam,
    access,
  ]) {
    await test(ctx);
    console.info("现场页面通过", page.viewportSize().width, test.name);
  }
}

export function verifyErrors(errors) {
  // 只允许虚构直传、检查故障和撤权三个响应。
  const outage = errors.filter((message) => /Failed to load resource.*503/.test(message));
  const denied = errors.filter((message) => /Failed to load resource.*403/.test(message));
  assert(outage.length <= 2 && denied.length <= 1);
  assert.deepEqual(
    errors.filter((message) => !outage.includes(message) && !denied.includes(message)),
    [],
  );
}

async function inspect(browser, fixtures, viewport, folder) {
  const event = await eventFor(2);
  const test = fixtureFor(event);
  fixtures.use(test);
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: event.home.as_of,
  });
  try {
    await exerciseActivities(page, event, folder);
    assert(test.requests.some((call) => call.signed && call.path.endsWith("/home")));
    assert.deepEqual(
      test.requests.filter((call) => call.status >= 400),
      [],
    );
    verifyErrors(errors);
  } finally {
    await page.close();
  }
}
async function main() {
  const folder = await outputFolder(process.argv[2]);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) await inspect(browser, fixtures, viewport, folder);
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
