import assert from "node:assert/strict";
import { button, manage } from "./scenes/browser.mjs";
import { confirmAction, save, selected } from "./admin-interactions.mjs";
import { report, paper } from "./handouts-fixtures.mjs";

const upload = (area) => area.locator("input[type=file]");

async function expand({ area }) {
  if ((await area.getAttribute("open")) === null) await area.locator(":scope > summary").click();
}

export async function hostPage(ctx) {
  const { page, state } = ctx;
  await page.bringToFront();
  await page.clock.setFixedTime(new Date(state.event.home.as_of));
  await manage(page, "#event-activity-" + state.board.id);
  const panel = page.locator(".ec-panel");
  const session = panel
    .locator(".ec-sessions > li")
    .filter({ has: page.getByText(report.title, { exact: true }) });
  const area = session.locator(".ec-handouts");
  const host = { ...ctx, panel, session, area };
  await selected(host, state.board);
  await expand(host);
  return host;
}

export async function authorize(host, revision) {
  const { area, state, picture, session } = host;
  const check = area.getByRole("checkbox", { name: /已取得讲者授权/ });
  const allow = button(area, "开放讲者资料");
  assert.equal(await check.isChecked(), false);
  assert(await allow.isDisabled());
  assert.equal(await upload(area).count(), 0);
  await check.check();
  assert(await allow.isEnabled());
  if (revision === 1) await picture("consent", session);
  await save(host, allow);
  await upload(area).waitFor({ state: "attached" });
  assert.equal(state.serial, revision);
  assert.equal(await check.count(), 0);
  if (revision > 1) assert.equal(await button(area, paper(1).name).count(), 0);
  const file = paper(revision);
  await upload(area).setInputFiles(file);
  await button(area, file.name).waitFor();
  await button(area, "撤下附件").waitFor();
  assert.equal(state.transfer, "complete");
  assert.equal(state.files.at(-1).entry_id, state.entry);
  await picture("uploaded-" + revision, area);
}

export async function editSession(host) {
  const { page, state, session, panel, area, picture } = host;
  const entry = state.entry;
  await button(session, "编辑环节").click();
  await panel.getByLabel("主讲人（选填）").fill("叶澄");
  const warning = panel.locator(".ec-note").filter({ hasText: "撤回资料授权" });
  await warning.waitFor();
  await picture("identity-warning", warning);
  await confirmAction(page, button(panel, "保存环节"), /撤回.*旧下载链接.*重新上传/, false);
  assert.equal(state.entry, entry);
  await panel.getByLabel("主讲人（选填）").fill(report.speaker);
  await panel.getByLabel("地点（选填）").fill("二楼南侧");
  await panel.getByLabel("开始时间").fill("2031-09-16T13:10");
  await warning.waitFor({ state: "detached" });
  await save(host, button(panel, "保存环节"));
  await expand(host);
  await button(area, paper(1).name).waitFor();
  await session.getByText(/二楼南侧/).waitFor();
  assert.equal(state.entry, entry);
  await confirmAction(page, button(session, "删除环节"), /撤回.*旧下载链接.*重新上传/, false);
}

export async function withdraw(host) {
  const { page, area, state } = host;
  await page.bringToFront();
  await save(host, button(area, "撤回资料授权"), /撤回.*旧下载链接.*重新上传/);
  assert(!state.entry);
  assert.equal(await area.locator(".ac-files").count(), 0);
  assert.equal(await upload(area).count(), 0);
}

export async function cleanup(ctx) {
  const host = await hostPage(ctx);
  const { area, panel, picture } = host;
  await button(area, paper(2).name).waitFor();
  assert.equal(await upload(panel).count(), 0);
  assert.equal(await button(panel, "开放讲者资料").count(), 0);
  await button(area, "撤下附件").click();
  await button(area, "确认撤下附件").waitFor();
  await picture("after-event", area);
  await button(area, "确认撤下附件").click();
  await button(area, paper(2).name).waitFor({ state: "detached" });
  assert(host.state.files.at(-1).removed);
  await withdraw(host);
  assert.equal(await panel.locator(".ec-handouts").count(), 0);
}
