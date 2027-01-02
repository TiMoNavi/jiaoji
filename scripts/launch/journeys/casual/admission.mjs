import assert from "node:assert/strict";
import { button, capture, invitation, manage, observation, waitNotice } from "./shared.mjs";

async function refused(c, event) {
  const page = await c.login("denied", event.invite);
  const registration = await invitation(c, "denied", event);
  assert.equal(registration.viewer?.state, "left");
  assert.equal(registration.viewer.event_id, null);
  const notice = await waitNotice(c, "denied", event, "approval");
  const start = button(page, "申请参加");
  await capture(c, "denied", "08-denied", "被拒后重开邀请，只能在场外重新申请", start);
  await start.click();
  const dialog = page.getByRole("dialog", { name: "报名参加" });
  await dialog.locator(".en-continue, .en-walk-actions, [role='alert']").first().waitFor();
  const prompt = dialog
    .locator(".en-join-intro:visible, .en-walk-page:visible, [role='alert']")
    .first();
  const guidance = await prompt.innerText();
  const next = guidance.split("\n").find((line) => /重新报名|重新申请|联系主办方/u.test(line));
  const gap = /未通过|没有通过|被拒/u.test(guidance) ? "" : "页面没有明确说明申请被拒。";
  await capture(c, "denied", "08-reapply", "点开申请，查看能否重新报名，不再次提交", prompt);
  await observation(c, "08-denied", notice.title, next ?? "", gap);
  await page.keyboard.press("Escape");
  assert.equal((await invitation(c, "denied", event)).viewer.state, "left");
}

async function waitlisted(c, event) {
  const page = await c.login("wait", event.invite);
  const status = await invitation(c, "wait", event);
  assert.equal(status.viewer?.state, "waitlisted");
  assert.equal(status.viewer.event_id, null);
  await button(page, "候补中 · 查看进度").click();
  const dialog = page.getByRole("dialog", { name: "候补进度" });
  const note = dialog.getByText(/你还在候补/u);
  await button(dialog, "刷新进度").waitFor();
  await capture(c, "wait", "08-wait", "原来的候补仍在排队，可刷新进度，补上后会收到通知", note);
  await button(dialog, "关闭").click();
}

async function toggleQueue(c, event, enabled) {
  const page = await manage(c, event, "edit");
  const row = page.locator('#event-registration a[href="#event-change-capacity"]');
  await row.click();
  const dialog = page.getByRole("dialog", { name: "修改人数" });
  const queue = dialog.getByRole("checkbox", { name: "满了排候补" });
  if ((await queue.isChecked()) !== enabled) {
    await queue.setChecked(enabled);
    await button(dialog, "保存").click();
  } else await button(dialog, "关闭").click();
  await dialog.waitFor({ state: "hidden" });
  const value = row.filter({ hasText: enabled ? "满了排候补" : "不排候补" });
  const caption = enabled ? "恢复接收新候补，人数上限没变" : "满员后，主办方暂时关闭新候补";
  await capture(c, "host", enabled ? "08-reopened" : "08-closed", caption, value);
}

async function full(c, event) {
  const page = await c.login("full", event.invite);
  const data = await invitation(c, "full", event);
  assert.ok(data.full);
  assert.equal(data.viewer?.state, null);
  assert.equal(data.info.waitlist_enabled, false);
  const action = button(page, "名额已满");
  assert.ok(await action.isDisabled());
  await capture(c, "full", "08-full", "满员且不接收新候补，报名按钮不可用", action);
  const message = await page.locator(".ev-actions").innerText();
  const next = message
    .split("\n")
    .find((line) => /联系主办方|稍后再|查看其他活动|关注.*名额/u.test(line));
  const gap = next ? "" : "提示名额已满，按钮附近没有说明下一步。";
  await observation(c, "08-full", await action.innerText(), next ?? "", gap);
}

export async function admissionErrors(c) {
  const event = c.state.hack;
  assert.ok(event?.id, "请先完成主场报名和审核");
  if (event.restoreQueue) await toggleQueue(c, event, true);
  const page = await manage(c, event, "members");
  const host = await c.read("host", "/api/events/" + event.id);
  assert.equal(host.join_policy, "approval");
  assert.equal(host.member_count, host.info.capacity);
  assert.ok(host.waitlisted_count > 0);
  assert.notEqual(host.info.waitlist_enabled, false, "请先恢复主场接收候补再核对");
  const list = page.locator("#event-members");
  await list.locator(".attendee-tabs button").filter({ hasText: "候补" }).click();
  const row = list.locator('tr[data-state="waitlisted"]').filter({ hasText: c.names.wait });
  await capture(c, "host", "08-queue", "主办方确认满员后已有一人在候补", row);
  await refused(c, event);
  event.restoreQueue = true;
  await c.save();
  try {
    await toggleQueue(c, event, false);
    await full(c, event);
  } finally {
    await toggleQueue(c, event, true);
    delete event.restoreQueue;
    await c.save();
  }
  const renewed = await invitation(c, "full", event);
  assert.ok(renewed.full && renewed.info.waitlist_enabled !== false);
  await waitlisted(c, event);
}
