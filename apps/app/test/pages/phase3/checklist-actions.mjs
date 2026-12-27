import assert from "node:assert/strict";
import { fileFor, replacementId } from "./checklist-api.mjs";
import { galleryId, key, manual } from "./checklist-state.mjs";
import { answer, manualStart, stageOf } from "./wizard.mjs";

export const button = (root, name) => root.getByRole("button", { name, exact: true });

export async function linkChoice({ page, state, take }) {
  await button(page, "接着聊").click();
  const input = page.getByLabel("作品链接");
  await input.fill(manual.link);
  await button(page, "添加").click();
  const retry = button(page, "重试");
  await retry.waitFor();
  assert.equal(await input.inputValue(), manual.link);
  await take("u03-link-failed", retry);
  await retry.click();
  const choice = page.getByRole("checkbox", { name: /shiori\.example/ });
  const save = button(page, "保存资料，自己填");
  await save.waitFor();
  assert(await choice.isChecked());
  await take("u03-link-ready", choice);
  await save.click();
  await stageOf(page, "made").waitFor();
  await button(page, "返回").click();
  assert.deepEqual(state.materialIds, [key(41)]);
  await choice.uncheck();
  const skip = button(page, "不使用资料，自己填");
  await take("u03-link-removed", skip);
  await skip.click();
  await stageOf(page, "made").waitFor();
  assert.deepEqual(state.materialIds, []);
}

export async function manualQuestions({ page, state, take }) {
  const welcome = stageOf(page, "welcome");
  await welcome.getByRole("heading", { name: /你的画像已经有 3 项了/ }).waitFor();
  await welcome.getByText(manual.role, { exact: true }).waitFor();
  await welcome.getByText(manual.skills, { exact: true }).waitFor();
  await welcome.getByText("报名时填的", { exact: true }).nth(1).waitFor();
  await take("welcome", welcome.getByRole("heading", { name: /你的画像已经有/ }));
  await manualStart(page);
  await stageOf(page, "made").getByText("最近用它做了什么？").waitFor();
  await answer(page, "made", manual.made, (_, input) => take("made", input));
  await stageOf(page, "part").waitFor();
  await page.reload();
  await stageOf(page, "part").waitFor();
  await button(page, "返回").click();
  assert.equal(await stageOf(page, "made").getByRole("textbox").inputValue(), manual.made);
  await button(page, "沿用原来的回答").click();
  await answer(page, "part", manual.part, (_, input) => take("part", input));
  await answer(page, "offer", manual.offer, (_, input) => take("offer", input));
  const need = stageOf(page, "need");
  await need.getByLabel("这场想找").fill(manual.need);
  await button(need, "只给推荐用").click();
  await take("private-need", need.getByRole("group", { name: "谁能看到这一条" }));
  await button(need, "保存并继续").click();
  await button(page, "先用默认头像").click();
  const review = stageOf(page, "review");
  await review.getByText(manual.need, { exact: false }).first().waitFor();
  await button(review, "补一句介绍").click();
  await answer(page, "headline", manual.headline);
  await take("all-answers", review.getByRole("heading", { name: "先核对一遍内容" }));
  await button(review, "都对，确认 6 项再预览").click();
  await verifyPrivateNeed({ page, state, take });
}

async function verifyPrivateNeed({ page, state, take }) {
  const panel = stageOf(page, "preview");
  await panel.locator(".pv-card").waitFor();
  assert.equal(state.draft.pending.length, 0);
  assert(!JSON.stringify(state.draft.profile).includes(manual.need));
  assert(!(await panel.innerText()).includes(manual.need));
  assert(!state.publications.length);
  await take("confirmed-preview");
  for (const [label, target] of [
    ["卡片", ".pv-fields"],
    ["完整画像", ".pv-manual .profile-paper"],
    ["分享版", ".draft-share .share-sheet"],
  ]) {
    await button(panel, label).click();
    await panel.locator(target).waitFor();
    assert(!(await panel.innerText()).includes(manual.need));
  }
}

export async function returningMember({ page, state, take }) {
  const next = button(page, "都对，继续");
  await take("already-published", next);
  await next.click();
  const review = stageOf(page, "review");
  const previous = review.getByText(manual.need, { exact: false }).first();
  await previous.waitFor();
  await take("need-saved", previous);
  await button(review, "修改").click();
  const need = stageOf(page, "need");
  await button(need, "改").click();
  assert.equal(await need.getByRole("textbox").inputValue(), manual.need);
  assert.equal(await button(need, "只给推荐用").getAttribute("aria-pressed"), "true");
  await take("need-private-edit", button(need, "停止这条需要"));
  await button(need, "同场的人能看到").click();
  await button(need, "保存并继续").click();
  await verifyVisibleNeed(page, take);
  await button(review, "修改").click();
  await button(need, "改").click();
  await button(need, "停止这条需要").click();
  await review.getByText("还没填写", { exact: true }).waitFor();
  assert.equal(await previous.count(), 0);
  const writes = state.calls.filter((call) => call.method !== "GET");
  assert.deepEqual(writes, [
    { method: "PATCH", path: "/api/match/events/" + state.eventId + "/needs/" + key(91) },
    { method: "POST", path: "/api/match/events/" + state.eventId + "/needs/" + key(91) + "/stop" },
  ]);
}

async function verifyVisibleNeed(page, take) {
  await button(stageOf(page, "review"), "都对，看看效果").click();
  const panel = stageOf(page, "preview");
  await panel.locator(".pv-card").waitFor();
  assert(!(await panel.innerText()).includes(manual.need));
  for (const [label, name] of [
    ["卡片", "card"],
    ["完整画像", "manual"],
  ]) {
    await button(panel, label).click();
    const visible = panel.getByText(manual.need, { exact: true });
    await visible.waitFor();
    await take("need-members-" + name, visible);
  }
  await button(panel, "分享版").click();
  await panel.locator(".draft-share .share-sheet").waitFor();
  assert(!(await panel.innerText()).includes(manual.need));
  await button(panel, "返回").click();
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
  await button(page, "只写一项兴趣").click();
  const interest = page.getByLabel("我感兴趣的事");
  await interest.fill(manual.first);
  await interest.blur();
  assert.equal(await page.getByLabel("我能帮忙的事").count(), 0);
  const manualOnly = button(page, "下一步");
  await take("u03-interest-only", interest);
  await manualOnly.click();
  await button(page, "还没想好").click();
  const skip = button(page, "先用默认头像");
  await take("u06-no-photo", skip);
  await skip.click();
  const pending = page.locator(".iv-facts li[data-draft]");
  await pending.getByText("本人填写").waitFor();
  assert.deepEqual(state.materialIds, []);
  assert.equal(state.draft.pending.length, 1);
  await take("u03-manual-review", pending);
  await update(scope);
  await button(page, "都对，看看效果").waitFor();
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
  await button(page, "都对，看看效果").waitFor();
  await update(scope);
  await button(page, "选照片").click();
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
  await button(page, "返回").click();
  await button(page, "选照片").click();
  await page.getByLabel("放在哪里").selectOption(galleryId);
  await button(page, "移除照片").click();
  const skip = button(page, "先用默认头像");
  await skip.waitFor();
  assert.equal(await page.locator(".iv-current-photo").count(), 0);
  assert.deepEqual(state.photos, ["add", "replace", "remove"]);
  const slot = page.getByLabel("放在哪里");
  assert.equal(await slot.locator(`option[value="${galleryId}"]`).count(), 0);
  assert.equal(await slot.inputValue(), "gallery");
  assert.equal(await page.getByLabel("可用照片").inputValue(), "");
  await take("u06-removed", slot);
  await skip.click();
  await button(page, "都对，看看效果").waitFor();
}
