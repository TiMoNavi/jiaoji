import assert from "node:assert/strict";
import { fileFor, replacementId } from "./checklist-api.mjs";
import { galleryId, key, manual } from "./checklist-state.mjs";

export const button = (root, name) => root.getByRole("button", { name, exact: true });

export async function linkChoice({ page, state, take }) {
  await button(page, "先交资料").click();
  const input = page.getByLabel("作品链接");
  await input.fill(manual.link);
  await button(page, "添加").click();
  const retry = button(page, "重试");
  await retry.waitFor();
  assert.equal(await input.inputValue(), manual.link);
  await take("u03-link-failed", retry);
  await retry.click();
  const choice = page.getByRole("checkbox", { name: /shiori\.example/ });
  const save = button(page, "确认 1 份资料，去快填");
  await save.waitFor();
  assert(await choice.isChecked());
  await take("u03-link-ready", choice);
  await save.click();
  await button(page, "核对资料").click();
  assert.deepEqual(state.materialIds, [key(41)]);
  await choice.uncheck();
  const skip = button(page, "不使用资料，去快填");
  await take("u03-link-removed", skip);
  await skip.click();
  await button(page, "先交资料").waitFor();
  assert.deepEqual(state.materialIds, []);
}

async function update({ page, state, take }) {
  const returning = state.kind === "return";
  const text = returning ? manual.updated : manual.revision;
  const original = returning ? manual.previous : manual.first;
  const row = page.locator(".iv-facts li").filter({ hasText: original });
  await button(row, "修改与权限").click();
  const editor = page.getByRole("dialog", { name: "修改画像内容" });
  await editor.getByRole("textbox", { name: "标题" }).fill(text);
  await editor
    .getByRole("combobox", { name: "可见范围" })
    .selectOption(returning ? "public" : "event");
  await editor.getByRole("checkbox", { name: "用于判断是否合适" }).uncheck();
  await editor.getByRole("checkbox", { name: /写入推荐理由/ }).uncheck();
  const save = button(editor, "确认并保存修改");
  if (!returning)
    await take("u05-edit-permissions", editor.getByRole("combobox", { name: "可见范围" }));
  await save.click();
  await editor.waitFor({ state: "hidden" });
  const current = page.locator(".iv-facts li").filter({ hasText: text });
  await current.getByText(/已确认/).waitFor();
  await current.getByText(/本人填写 · 你已修改/).waitFor();
  assert.match(await current.innerText(), returning ? /已确认 · 公开/ : /已确认 · 同场成员/);
  await take(returning ? "u05-draft-updated" : "u05-edit-confirmed", current);
}

export async function interestOnly(scope) {
  const { page, take, state } = scope;
  const interest = page.getByLabel("我感兴趣的事");
  await interest.fill(manual.first);
  await interest.blur();
  assert.equal(await page.getByLabel("我能帮忙的事").inputValue(), "");
  const manualOnly = button(page, "只保存手填，去核对");
  await take("u03-interest-only", interest);
  await manualOnly.click();
  const pending = page.locator(".iv-facts li[data-draft]");
  await pending.getByText("本人填写").waitFor();
  assert.deepEqual(state.materialIds, []);
  assert.equal(state.draft.pending.length, 1);
  await take("u03-manual-review", pending);
  await update(scope);
  await button(page, "照片").click();
  const skip = button(page, "略过照片，去核对");
  await take("u06-no-photo", skip);
  await skip.click();
  await button(page, "预览并发布").waitFor();
  assert.equal(state.photos.length, 0);
}

async function retryPhoto({ page, take, state }) {
  const slot = page.getByLabel("放在哪里");
  await slot.selectOption("gallery");
  const library = page.getByLabel("可用照片");
  await library.waitFor();
  assert.doesNotMatch(await library.innerText(), /尚未处理/);
  await page.getByLabel("选择照片").setInputFiles(fileFor(state));
  const retry = button(page, "重试");
  await retry.waitFor();
  assert.equal(await page.locator(".iv-new-photo").count(), 0);
  assert(await button(page, "使用这张照片").isDisabled());
  await take("u06-processing-failed", retry);
  await retry.click();
  await page.getByAltText("这次选择的照片").waitFor();
  assert.equal(await library.inputValue(), key(12));
  await page.getByLabel("可见范围", { exact: true }).selectOption("event");
  const caption = page.getByLabel(/照片说明/);
  await caption.fill(manual.photo);
  await caption.blur();
  await take("u06-retry-gallery", caption);
  await button(page, "使用这张照片").click();
  await slot.selectOption(galleryId);
  await button(page, "移除照片").waitFor();
  assert.deepEqual(state.photos, ["add"]);
}

export async function choosePhotos(scope) {
  const { page, state, take } = scope;
  await button(page, "预览并发布").waitFor();
  await update(scope);
  await button(page, "照片").click();
  await retryPhoto(scope);
  await page.getByLabel("可用照片").selectOption(replacementId);
  const caption = page.getByLabel(/照片说明/);
  await caption.fill(manual.replacement);
  await caption.blur();
  const replace = button(page, "替换这张照片");
  await take("u06-replace-photo", caption);
  await replace.click();
  const current = page.locator(".iv-current-photo");
  await page.locator('.iv-current-photo[src$="' + key(22) + '"]').waitFor();
  assert.deepEqual(state.photos, ["add", "replace"]);
  await take("u06-replaced", current);
}

export async function removePhoto({ page, state, take }) {
  await button(page, "移除照片").click();
  const skip = button(page, "略过照片，去核对");
  await skip.waitFor();
  assert.equal(await page.locator(".iv-current-photo").count(), 0);
  assert.deepEqual(state.photos, ["add", "replace", "remove"]);
  const slot = page.getByLabel("放在哪里");
  assert.equal(await slot.locator(`option[value="${galleryId}"]`).count(), 0);
  await slot.selectOption("gallery");
  await take("u06-removed", slot);
  await skip.click();
  await button(page, "预览并发布").waitFor();
}
