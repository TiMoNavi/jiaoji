import assert from "node:assert/strict";
import { unlink } from "node:fs/promises";
import { answers, request, scanInvite } from "./event/admissions.mjs";
import {
  button,
  click,
  confirm,
  dashboard,
  editBoard,
  eventPath,
  exact,
  field,
  home,
  newAddress,
  notice,
  part,
  prize,
  sessionTitle,
  shot,
  taskTitle,
  visit,
} from "./event/ui.mjs";

async function myEvent(c, pending) {
  const page = await c.login("maker", "/events");
  const card = page.locator("#event-" + c.state.hack.id + " a.event-card");
  await exact(card, pending ? "待审核" : "进行中").waitFor();
  await exact(card, pending ? "查看进度" : "进入活动").waitFor();
  assert.equal(await card.getAttribute("href"), c.state.hack.home);
  assert.equal(await page.locator(".sky-welcome[open]").count(), 0, "我的活动被首次介绍挡住了");
  if (pending) await shot(c, "maker", "02-in-review", "我的活动显示待审核，林禾可以查看进度", card);
  else await shot(c, "maker", "02-accepted", "林禾的活动卡从查看进度变为进入活动", card);
  return card;
}

async function welcome(c) {
  const page = await c.go("maker", "/");
  const intro = page.locator(".sky-welcome[open]");
  await shot(c, "maker", "02-welcome", "林禾第一次打开首页时看到介绍，可以跳过", intro);
  await click(intro, "跳过");
  await intro.waitFor({ state: "hidden" });
}

export async function apply(c) {
  let page;
  await part(c, "registered", async () => {
    await scanInvite(c);
    page = await c.page("maker");
  });
  await part(c, "apply-maker", () => request(c, "maker", page));
  await part(c, "in-review", () => myEvent(c, true));
  await part(c, "welcome", welcome);
}

async function approved(c) {
  const card = await myEvent(c, false);
  await card.click();
  const page = card.page();
  await page.locator(".mh-more").waitFor();
  const approval = await notice(c, "approval", "你的报名状态有更新", page);
  await shot(c, "maker", "02-approved", "林禾收到报名状态更新，点击可看本场报名信息", approval);
  await approval.click();
  await page.waitForURL((url) => url.hash === "#registration");
  const registration = page.locator(".en-personal");
  await registration.locator(".en-sheet-heading").filter({ hasText: "已提交" }).waitFor();
  await shot(
    c,
    "maker",
    "02-registration",
    "通过审核后，林禾在活动里读到自己的报名回答",
    registration.locator(".en-sheet").getByText(answers.maker),
  );
}

async function relocation(c) {
  const change = await notice(c, "event_change", "活动的时间或地点有更新");
  await shot(c, "maker", "02-changed", "林禾收到场地变动通知", change);
  await change.click();
  const page = change.page();
  await page.waitForURL((url) => url.hash === "#intro");
  await shot(
    c,
    "maker",
    "02-venue",
    "活动详情显示新地点在二楼靠江展厅",
    exact(page.locator(".mh-details"), newAddress),
  );
  await click(page.locator(".mh-subpage"), "活动主页");
  const stage = page.locator('.mh-phases [aria-current="step"]').filter({ hasText: "签到" });
  await shot(c, "maker", "02-home", "回到活动主页，当前步骤是签到", stage);
  const state = await c.read("maker", eventPath(c) + "/home");
  assert.equal(state.profile.state, "empty", "首次到场时不应已有画像");
}

async function readGate(c, screen) {
  await screen.bringToFront();
  await screen
    .locator(".ec-code small")
    .filter({ hasText: /^(?:[5-9]|[1-9][0-9]+) 秒后/ })
    .waitFor({ timeout: 45_000 });
  const path = c.file("02-gate.png");
  await screen.getByRole("img", { name: "签到二维码" }).screenshot({ path });
  let url;
  try {
    url = new URL(await c.scan(path));
  } finally {
    await unlink(path);
  }
  const { id, boards, code } = c.state.hack;
  assert.equal(url.origin, new URL(c.origin).origin);
  assert(!url.username && !url.password && !url.hash, "签到码链接格式异常");
  assert.equal(url.pathname, "/checkin");
  assert.equal(url.searchParams.get("event"), id);
  assert.equal(url.searchParams.get("activity"), boards.checkin);
  assert.equal(url.searchParams.get("code"), code);
  assert(url.searchParams.get("t"), "签到码缺少本轮凭据");
  return url.href;
}

async function checkIn(c) {
  await home(c, "maker");
  const screen = await c.login("host", c.state.hack.checkin);
  const page = await c.go("maker", await readGate(c, screen));
  await page.getByRole("heading", { name: "签到成功" }).waitFor();
  await page.locator(".jr-facts").getByText("扫码签到").waitFor();
  await shot(
    c,
    "maker",
    "02-checkin",
    "林禾扫码签到成功，显示首次到场时间和签到场次",
    page.locator(".jr-moment time"),
  );
  await screen.bringToFront();
  const count = screen.locator(".act-count b").filter({ hasText: /^1$/ });
  await shot(c, "host", "01-attended", "签到大屏的到场人数从零变为一人", count);
  await (await c.page("maker")).bringToFront();
  await page.getByRole("link", { name: "进入活动主页" }).click();
  await page.locator(".mh-more").waitFor();
}

async function schedule(c) {
  const area = await visit(c, "maker", "schedule");
  const rows = area.locator(".ac-session");
  await rows.nth(2).waitFor();
  assert.deepEqual(await rows.locator("h4").allTextContents(), [
    sessionTitle,
    "原型共创",
    "作品演示与投票",
  ]);
  for (const row of await rows.all()) await exact(row, newAddress).waitFor();
  await shot(c, "maker", "02-schedule", "林禾查看三个环节，日程里的地点也是二楼", rows.nth(1));
}

export async function arrive(c) {
  await part(c, "approved", approved);
  await part(c, "relocation", relocation);
  await part(c, "checkin", checkIn);
  await part(c, "schedule-read", schedule);
}

async function complete(c) {
  const tasks = await visit(c, "maker", "tasks");
  const row = tasks.locator(".ac-card").filter({ hasText: taskTitle });
  const done = exact(row, "已完成");
  await done.or(button(row, "确认打卡")).waitFor();
  if (!(await done.isVisible())) await click(row, "确认打卡");
  await shot(c, "maker", "02-task", "林禾展示转角提示后，任务显示已完成", done);
}

async function eligible(c) {
  const lottery = await visit(c, "maker", "lottery");
  await lottery.getByText(prize).waitFor();
  const hint = lottery.getByText("你已满足抽奖条件，等待主办方开奖。");
  await shot(c, "maker", "02-eligible", "签到和任务都已达标，林禾有资格参加抽奖", hint);
}

async function draw(c) {
  const panel = await editBoard(c, "lottery");
  const winner = panel.locator(".jr-prizes").filter({ hasText: prize });
  const draw = button(panel, "开奖");
  await draw.or(winner).waitFor();
  if (!(await winner.isVisible())) {
    await shot(
      c,
      "host",
      "01-draw",
      "主办方核对手绘地图奖项，一人符合条件",
      exact(panel, "还能抽 1 人"),
    );
    await confirm(draw, /现在抽取“江畔手绘地图”？预计抽出 1 人/);
  }
  await shot(
    c,
    "host",
    "01-winner",
    "主办方开奖，林禾获得江畔手绘地图",
    exact(winner, c.names.maker),
  );
  const lottery = await visit(c, "maker", "lottery");
  const list = lottery.locator(".jr-prizes").filter({ hasText: prize });
  await shot(
    c,
    "maker",
    "02-winner",
    "林禾查看中奖名单，看到自己的名字和奖品",
    exact(list, c.names.maker),
  );
}

export async function onsite(c) {
  await part(c, "task-complete", complete);
  await part(c, "eligible", eligible);
  await part(c, "draw", draw);
}

async function sendFeedback(c) {
  const form = await visit(c, "maker", "feedback");
  const first = button(form, "提交反馈");
  const saved = button(form, "更新反馈");
  await first.or(saved).waitFor();
  if (await first.isVisible()) {
    await field(form, "还想再参加").check();
    await field(form, "场地设施").check();
    await first.click();
    await exact(form, "已保存，谢谢你的反馈。").waitFor();
  }
  await shot(c, "maker", "02-feedback", "林禾愿意再参加，希望改进场地设施，反馈已保存", saved);
  const reread = await visit(c, "maker", "feedback");
  await button(reread, "更新反馈").waitFor();
  assert(await field(reread, "还想再参加").isChecked());
  assert(await field(reread, "场地设施").isChecked());
}

async function feedbackReport(c) {
  const page = await dashboard(c, "report");
  const section = page.locator(".org-report section").filter({ hasText: /活动评价|活动反馈/ });
  await exact(section, "分档人数").waitFor();
  await exact(section, "少于 5").waitFor();
  assert(!(await section.innerText()).includes(c.names.maker));
  await shot(c, "host", "01-feedback", "反馈不足五份，主办方只看到汇总提示", section);
}

export async function feedback(c) {
  await part(c, "feedback", sendFeedback);
  await part(c, "feedback-report", feedbackReport);
}
