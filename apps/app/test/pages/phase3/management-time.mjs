import assert from "node:assert/strict";
import { button } from "../creation-flow.mjs";
import { openTab, manualControls } from "../organizer-navigation.mjs";

const live = async (page) => {
  await openTab(page, "现场");
  await page.locator(".console-flow li").first().waitFor();
};
const selectStep = (panel, index) =>
  panel.locator('.timeline-list [data-step-index="' + index + '"]');

export async function checkSchedule(page, plan) {
  await live(page);
  await page.locator('a[href="#event-steps"]').click();
  const periods = page.locator("#event-timeline .timeline-title strong");
  await periods.first().waitFor();
  assert.deepEqual(
    await periods.allTextContents(),
    plan.phases.map((period) => period.label),
  );
}

export async function periods({ page, state, picture }) {
  await live(page);
  const selected = page.locator('.console-flow li[aria-current="step"] b');
  assert.equal(await selected.innerText(), "破冰");
  await picture("timeline", "#event-timeline");
  await (await manualControls(page)).selectOption("group");
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/玩/).first().waitFor();
  assert.equal(state.plan.manual_phase, null);
  await button(dialog, "确认切换").click();
  await selected.filter({ hasText: "玩" }).waitFor();
  assert.equal(state.plan.manual_phase, "group");
  await manualControls(page);
  await picture("manual-phase", ".console-step-tools", "center");
  await button(page, "恢复自动").click();
  await button(dialog, "确认切换").click();
  await page.getByText("已恢复自动切换。", { exact: true }).waitFor();
  assert.equal(state.plan.manual_phase, null);
  assert.equal(await selected.innerText(), "破冰");
  await picture("automatic-phase", ".console-step-tools", "center");
}

async function openRow(panel, index) {
  const row = selectStep(panel, index);
  const toggle = row.locator(".timeline-title");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await row.locator(".timeline-bounds").waitFor();
  return row;
}

async function timeZones(panel, end) {
  const before = await end.inputValue();
  await panel.locator(".timeline-zone summary").click();
  const zone = panel.getByLabel("活动时区");
  await zone.selectOption("UTC");
  assert.notEqual(await end.inputValue(), before);
  await zone.selectOption("Asia/Shanghai");
  assert.equal(await end.inputValue(), before);
}

export async function editTime({ page, state, picture }) {
  await page.locator('a[href="#event-steps"]').click();
  const panel = page.locator("#event-timeline");
  const first = await openRow(panel, 1);
  const end = first.getByLabel("结束时间", { exact: true });
  await timeZones(panel, end);
  const revision = state.plan.revision;
  await end.fill("2031-09-16T14:00");
  await button(panel, "保存时间线").click();
  await panel.getByRole("alert").filter({ hasText: "重叠" }).waitFor();
  assert.equal(state.plan.revision, revision);
  const original = structuredClone(state.plan.phases[3]);
  await end.fill("2031-09-16T11:40");
  const next = await openRow(panel, 2);
  await next.getByLabel("开始时间", { exact: true }).fill("2031-09-16T11:40");
  await next.locator(".timeline-name").getByLabel("名称", { exact: true }).fill("合作造桥");
  await picture("time-editor", '.timeline-list [data-step-index="2"]', "center");
  await button(panel, "保存时间线").click();
  await panel.getByRole("alert").filter({ hasText: "确认修改正在进行的步骤" }).waitFor();
  assert.equal(state.plan.revision, revision);
  await button(panel, "确认保存").click();
  await panel.getByText("时间线已保存。", { exact: true }).waitFor();
  assert.equal(state.plan.revision, revision + 1);
  assert.equal(state.plan.phases[1].until, "2031-09-16T03:40:00.000Z");
  assert.equal(state.plan.phases[1].until, state.plan.phases[2].starts_at);
  assert.equal(state.plan.phases[2].label, "合作造桥");
  assert.deepEqual(state.plan.phases[3], original);
  await picture("time-saved", "#event-timeline");
}
