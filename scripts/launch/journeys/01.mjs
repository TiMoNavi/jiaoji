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
import {
  button,
  click,
  confirm,
  dashboard,
  editBoard,
  eventPath,
  exact,
  home,
  part,
  phase,
  projectName,
  shot,
  teamName,
  visit,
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
  const area = await visit(c, role, "contest");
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
  if (!plan.ended) {
    await page.locator('#event-actions a[href="#event-end"]').click();
    const dialog = page.getByRole("dialog", { name: "提前结束活动" });
    await shot(c, "host", "01-ending", "主办方确认结束后将进入回顾，不再接收报名", dialog);
    await click(dialog, "确认结束活动");
    await dialog.waitFor({ state: "hidden" });
  } else page = await dashboard(c);
  const recap = page.locator('a[href="#event-recap"]');
  await shot(c, "host", "01-ended", "主办方已结束比赛，页面出现发回顾入口", recap);
  const member = await home(c, "maker");
  const stage = member.locator('.mh-phases [aria-current="step"]').filter({ hasText: "回顾" });
  await shot(c, "maker", "02-ended", "参加者回到主页，活动进入回顾", stage);
  assert((await c.read("maker", eventPath(c) + "/home")).ended);
}

export async function results(c) {
  await part(c, "awards", () => phase(c, "awards", "颁奖"));
  await part(c, "publish-results", publishResults);
  for (const role of ["maker", "partner", "visitor"])
    await part(c, "results-" + role, () => ceremony(c, role));
  await part(c, "finish", finish);
}

export async function closeEvent(c) {
  await part(c, "recap", sendRecap);
  await part(c, "read-recap", readRecap);
  await part(c, "export", exportLists);
}
