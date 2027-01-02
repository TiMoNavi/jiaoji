import assert from "node:assert/strict";
import { button, click, pause, show } from "./scenes/browser.mjs";

function attach(input, file) {
  const { title: name, buffer, mimeType } = file;
  return input.setInputFiles({ name, buffer, mimeType });
}

async function restore(page, state, snap) {
  assert.equal(state.first, state.data.filled);
  assert.deepEqual(state.first.material_ids, [state.data.doc.id]);
  const resume = button(page, "让小云来访谈");
  await show(page, resume, 1200);
  await snap("restored");
  await click(resume);
}

async function speak(page, turn) {
  const box = page.locator(".tp-composer textarea:not([aria-hidden]):visible").first();
  await box.fill(turn.text);
  await pause(page, 1280);
  await click(button(page, "发送"));
}

async function talk(page, state, snap) {
  for (const [index, turn] of state.data.turns.entries()) {
    if (index) await speak(page, turn);
    const excerpt = turn.reply.split("\n")[0].slice(0, 14);
    const message = page.locator(".tp-chat").getByText(excerpt, { exact: false }).first();
    await message.waitFor();
    assert.equal(state.round, index + 1);
    await pause(page, 1900);
    await snap("interview-" + (index + 1));
  }
  await click(button(page, "下一步"));
  await click(button(page, "还没想好"));
  await page.getByRole("heading", { name: "放一张你的照片？" }).waitFor();
}

async function picture(page, state, index, snap) {
  const sheet = page.locator(".iv-sheet");
  const item = state.data.chosen[index];
  if (index === 1) {
    await sheet.getByRole("combobox", { name: /放在哪里/ }).selectOption(item.payload.fact_id);
  }
  await attach(sheet.getByLabel("选择照片"), state.files[index + 1]);
  await sheet.getByAltText("这次选择的照片").waitFor();
  if (index === 0) await sheet.getByLabel("可见范围").selectOption("public");
  const save = button(sheet, "使用这张照片");
  await show(page, save, 1280);
  await snap(index ? "project-image" : "portrait");
  await click(save);
  await sheet.getByAltText("当前配图").waitFor();
  assert.equal(state.selections, index + 1);
  await pause(page, 780);
}

async function check(page, state, snap) {
  await click(button(page, "去核对画像"));
  const waiting = page.locator(".iv-facts li[data-draft]");
  await waiting.first().waitFor();
  assert.equal(await waiting.count(), state.data.confirmations.length);
  await show(page, waiting.first(), 1700);
  await snap("review");
  for (const [i, row] of state.data.confirmations.entries()) {
    const text = state.data.chosen.at(-1).draft.pending.find((p) => p.id === row.id).text;
    const target = waiting.filter({ hasText: text });
    await click(button(target, "确认"));
    await target.waitFor({ state: "detached" });
    assert.equal(state.confirmations, i + 1);
    await pause(page, 650);
  }
  await page
    .getByText(/只会发布已确认的内容/)
    .first()
    .waitFor();
  await snap("checked");
}

async function checkHeadline(page) {
  const lastWidth = await page.locator(".pp-share-modal .tp-card-line").evaluate((element) => {
    const selection = document.createRange();
    selection.selectNodeContents(element);
    const last = Array.from(selection.getClientRects())
      .filter((line) => line.width)
      .at(-1);
    return (last?.width ?? 0) / Number.parseFloat(getComputedStyle(element).fontSize);
  });
  assert(lastWidth > 1.5, "发布卡末行只剩一个字");
}

async function publish(page, state, snap) {
  const preview = button(page, "都对，看看效果");
  await show(page, preview, 1050);
  await click(preview);
  const dialog = page.getByRole("region", { name: "预览与发布" });
  const permission = dialog.getByRole("checkbox", { name: /未登录访客/ });
  await dialog.waitFor();
  await pause(page, 1240);
  await snap("preview");
  await show(page, permission, 1250);
  assert(!(await permission.isChecked()));
  await permission.check();
  await show(page, button(dialog, "确认并发布"), 1600);
  await snap("consent");
  await click(button(dialog, "确认并发布"));
  await page.getByRole("dialog", { name: "发布好了" }).waitFor();
  await pause(page, 1750);
  assert(state.published);
  await checkHeadline(page);
  await snap("published");
}

export async function interview(page, state, snap) {
  await restore(page, state, snap);
  await talk(page, state, snap);
  await picture(page, state, 0, snap);
  await picture(page, state, 1, snap);
  await check(page, state, snap);
  await publish(page, state, snap);
}
