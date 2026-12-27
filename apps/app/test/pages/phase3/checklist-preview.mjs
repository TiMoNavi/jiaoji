import assert from "node:assert/strict";
import { button } from "./checklist-actions.mjs";
import { manual } from "./checklist-state.mjs";

const preview = (page) => page.getByRole("dialog", { name: "预览与发布" });
const published = (page) => page.getByRole("dialog", { name: "发布好了" });
const permission = (panel) => panel.getByRole("checkbox", { name: /本次发布允许未登录访客/ });

async function reader({ page, take }, label, name) {
  const dialog = preview(page);
  await button(dialog, label).click();
  const paper = dialog.locator(".profile-paper");
  await paper.getByText(manual.updated, { exact: false }).first().waitFor();
  const text = await paper.innerText();
  assert.equal(text.includes(manual.note), label === "本人");
  assert.equal(text.includes(manual.invitation), label !== "访客");
  assert.equal(text.includes(manual.replacement), label !== "访客");
  const photos = paper.locator('img[src*="/profile/media/"]');
  assert.equal(await photos.count(), label === "访客" ? 0 : 1);
  assert.doesNotMatch(text, /草稿仅自己可见|本场需要|shiori\.example/);
  await take("u05-preview-" + name);
  if (label === "同场") await take("u06-event-gallery", photos);
}

export async function readers(scope) {
  const { page, take, state } = scope;
  await button(page, "预览").click();
  const panel = preview(page);
  await panel.waitFor();
  for (const [label, name] of [
    ["本人", "owner"],
    ["同场", "event"],
    ["访客", "visitor"],
  ])
    await reader(scope, label, name);
  const version = panel.getByLabel("预览版本");
  await version.selectOption("published");
  const paper = panel.locator(".profile-paper");
  await paper.getByText(manual.previous, { exact: false }).first().waitFor();
  const text = await paper.innerText();
  for (const secret of [manual.updated, manual.note, manual.invitation, manual.replacement])
    assert(!text.includes(secret));
  assert.equal(state.previous.meta.publishedNo, 2);
  await take("u05-visitor-published");
  await version.selectOption("draft");
  await paper.getByText(manual.updated, { exact: false }).first().waitFor();
  await button(panel, "本人").click();
  await permission(panel).waitFor();
  await button(panel, "返回编辑").click();
  await button(page, "移除照片").waitFor();
}

async function open(page) {
  await button(page, "预览并发布").click();
  const panel = preview(page);
  const allow = permission(panel);
  await allow.waitFor();
  const update = button(panel, "更新已发布的画像");
  await update.waitFor();
  await page.waitForFunction((node) => !node.disabled, await update.elementHandle());
  assert(!(await allow.isChecked()), "公开授权必须逐版重新勾选");
  return { panel, allow, update };
}

export async function reissue(scope) {
  const { page, state, take } = scope;
  const { panel, allow, update } = await open(page);
  await allow.check();
  await take("u07-renew-selected", allow);
  await update.click();
  const error = panel.getByRole("alert").filter({ hasText: /这次没能发布/ });
  await error.waitFor();
  assert.equal(state.previous.meta.publishedNo, 2);
  assert(state.previous.facts.some((row) => row.text === manual.previous));
  assert(!(await allow.isChecked()));
  await take("u07-failed", error);
  await allow.check();
  await update.click();
  await button(published(page), "复制链接").waitFor();
  assert.equal(state.previous.meta.publishedNo, 3);
  assert(state.previous.facts.some((row) => row.text === manual.updated));
  await button(published(page), "返回修改").click();
  await published(page).waitFor({ state: "hidden" });
  const next = await open(page);
  await next.panel.getByText("画像和联系方式的可见范围").click();
  await take("u07-next-version", next.allow);
  await next.update.click();
  await published(page)
    .getByText(/当前没有可分享的公开版/)
    .waitFor();
  assert.equal(await button(published(page), "复制链接").count(), 0);
  assert.equal(state.account.public_page, false);
  assert.equal(state.account.share_path, null);
  assert.deepEqual(
    state.publications.map((item) => item.public_page),
    [true, true, false],
  );
  await take("u07-closed-public-link");
}
