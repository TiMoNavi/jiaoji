import assert from "node:assert/strict";
import { admissions } from "./event/admissions.mjs";
import { exportLists, readRecap, sendRecap } from "./event/close.mjs";
import { create, issuePoster } from "./event/publish.mjs";
import {
  moveVenue,
  openProjection,
  prepareLottery,
  prepareTasks,
  schedule,
  selectJudge,
  verifyPreset,
} from "./event/setup.mjs";
import { advance, followGuide, verifyPhase } from "./event/timeline.mjs";
import {
  button,
  click,
  confirm,
  dashboard,
  editBoard,
  eventPath,
  exact,
  part,
  projectName,
  shot,
  teamName,
  title,
} from "./event/ui.mjs";

export async function publish(c) {
  await part(c, "create", create);
  await part(c, "invite", issuePoster);
  await c.login("host", c.state.hack.manage);
  await part(c, "tasks", prepareTasks);
  await part(c, "lottery", prepareLottery);
  await part(c, "preset", verifyPreset);
}

export async function admit(c) {
  await admissions(c);
}

export async function announce(c) {
  await part(c, "change", moveVenue);
  await part(c, "schedule", schedule);
  await part(c, "judge", selectJudge);
  await part(c, "projection", openProjection);
}

async function publishResults(c) {
  const panel = await editBoard(c, "contest");
  const row = panel.locator(".ac-ranking .ac-result").filter({ hasText: projectName });
  await exact(row, "第 1 名").waitFor();
  await exact(row, teamName).waitFor();
  await exact(row, "9 分 · 1 位评委 · 2 票").waitFor();
  const done = button(panel, "撤回公布");
  if (!(await done.isVisible())) {
    await shot(c, "host", "01-ranking", "主办方核对实时汇总，一位评委打九分，观众投两票", row);
    await confirm(button(panel, "公布名次"), /公布后成绩锁定，打分和投票会停止。确认公布吗？/);
  }
  await done.waitFor();
  await shot(c, "host", "01-results", "转角路标的第一名已公布，评分和投票停止", row);
}

async function ceremony(c, role) {
  const area = await followGuide(c, role, "awards", "contest");
  const winner = area
    .locator('.jr-places li[data-champion="true"]')
    .filter({ hasText: projectName });
  await winner.getByRole("img", { name: "第 1 名" }).waitFor();
  await exact(winner, teamName).waitFor();
  await exact(winner, "1 位评委").waitFor();
  await exact(winner, "2 票").waitFor();
  assert.match(await winner.locator(".jr-score").textContent(), /^9\s*分$/);
  assert.equal(
    await area.getByRole("button", { name: /^投一票$|^已投，撤回$|^修改评分$/ }).count(),
    0,
  );
  await shot(
    c,
    role,
    "06-results-" + role,
    c.names[role] + "看到转角路标获得第一名，九分、两票",
    winner,
  );
}

async function finish(c) {
  let page = await dashboard(c, "edit");
  const plan = await c.read("host", eventPath(c) + "/phases");
  assert.equal(plan.event_id, c.state.hack.id);
  const { awards, after } = c.state.hack.phaseIds;
  assert(
    plan.phases.some(
      (step) => step.id === after && step.period === "after" && step.label === "回顾",
    ),
  );
  if (!plan.ended) {
    assert.equal(plan.current_phase, awards, "请先完成本场颁奖");
    await page.locator('#event-actions a[href="#event-end"]').click();
    const dialog = page.getByRole("dialog", { name: "提前结束活动" });
    await exact(dialog, title).waitFor();
    await shot(c, "host", "01-ending", "主办方确认结束后将进入回顾，不再接收报名", dialog);
    await click(dialog, "确认结束活动");
    await dialog.waitFor({ state: "hidden" });
  } else page = await dashboard(c);
  const recap = page.locator('a[href="#event-recap"]');
  await shot(c, "host", "01-ended", "主办方已结束比赛，页面出现发回顾入口", recap);
  const ended = await c.read("host", eventPath(c) + "/phases");
  assert(ended.ended, "后台没有确认本场已结束");
  assert.equal(ended.current_phase, after);
  assert.equal(ended.manual_phase, null);
}

export async function results(c) {
  await part(c, "awards", () => advance(c, "awards"));
  await part(c, "publish-results", publishResults);
  for (const role of ["maker", "partner", "visitor"])
    await part(c, "results-" + role, () => ceremony(c, role));
  await part(c, "finish-host", finish);
  await part(c, "finish", () => verifyPhase(c, "after"));
}

async function verifyRecap(c) {
  await readRecap(c);
  const member = await c.page("maker");
  const text = await member.locator(".mh-copy").innerText();
  const data = await c.read("maker", eventPath(c) + "/home");
  assert(data.ended && data.current_phase === c.state.hack.phaseIds.after);
  assert.equal(data.announcement, text);
  const page = await dashboard(c);
  const event = await c.read("host", eventPath(c));
  assert.equal(event.announcement, text, "参加者读到的回顾和主办方保存的正文不同");
  assert.equal(event.announcement_public, false);
  const post = page.locator(".console-last");
  await exact(post, text).waitFor();
  await shot(
    c,
    "host",
    "01-recap-checked",
    "后台回顾与林禾读到的全文相同，仅本场成员可见",
    exact(post, "仅本场成员可见"),
  );
}

export async function closeEvent(c) {
  await part(c, "recap", sendRecap);
  await part(c, "read-recap", verifyRecap);
  await part(c, "export", exportLists);
}
