import assert from "node:assert/strict";

const anchors = { 首页: "overview", 报名的人: "members", 现场: "timeline", 设置: "edit" };
const nav = (page) => page.getByRole("navigation", { name: "活动管理" });

export async function checkTab(page, name) {
  const menu = nav(page);
  await menu.locator('a[aria-current="page"][href="#event-' + anchors[name] + '"]').waitFor();
  assert.equal(await menu.getByRole("link").count(), 4);
  assert.equal(await menu.locator('[aria-current="page"]').count(), 1);
  for (const [label, anchor] of Object.entries(anchors)) {
    assert((await menu.locator('a[href="#event-' + anchor + '"]').innerText()).startsWith(label));
  }
}

export async function openTab(page, name) {
  await nav(page)
    .locator('a[href="#event-' + anchors[name] + '"]')
    .click();
  await checkTab(page, name);
  await page.waitForURL((url) => url.hash === "#event-" + anchors[name]);
}

export async function openEditor(page, field) {
  await page.locator('.console-body a[href="#event-change-' + field + '"]').click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  return dialog;
}

export async function manualControls(page) {
  const details = page
    .locator(".console-step-tools > details")
    .filter({ has: page.locator("summary").filter({ hasText: "手动切换" }) });
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  const select = details.getByRole("combobox", { name: "指定活动步骤" });
  await select.waitFor();
  return select;
}
