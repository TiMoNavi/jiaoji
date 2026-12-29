import assert from "node:assert/strict";
import { button, card, cardReason, openCards, openProfile } from "./discover-controls.mjs";
import { otherNeed } from "./discover-fixtures.mjs";
import { postbox } from "./discover-requests.mjs";
import { checkTopics } from "./discover-topics.mjs";

export async function compose(page, state, draft) {
  const attempts = state.topic?.attempts.length ?? 0;
  await button(page, "想认识").click();
  const panel = page.getByRole("dialog", { name: "好友申请" });
  await checkTopics(panel, state);
  assert(state.topic.selection.automatic);
  assert.equal(state.topic.attempts.length, attempts + 1);
  assert(await button(panel, "发送申请").isDisabled());
  const input = panel.getByRole("textbox", { name: "申请理由" });
  await input.fill(draft);
  assert.equal(await input.inputValue(), draft);
  return panel;
}

async function checkNotice(sheet, recheck) {
  const bottom = await sheet.getByRole("alert").evaluate((node) => {
    const range = new Range();
    range.selectNodeContents(node.firstChild);
    return range.getBoundingClientRect().bottom;
  });
  const rect = await recheck.boundingBox();
  assert(bottom > 0 && rect && rect.y - bottom >= 12);
  assert(rect.height >= 44);
}

async function interrupted(page, state, sheet, capture) {
  const recheck = button(sheet, "重新核对");
  await recheck.waitFor();
  assert(state.failures.includes(503));
  assert.match(await sheet.innerText(), /申请没有发出，理由已保留/);
  assert.doesNotMatch(await sheet.innerText(), /已失效|林禾/);
  assert.equal(await sheet.locator("textarea").count(), 0);
  assert(await page.locator(".jd-yes").isDisabled());
  await sheet.getByText("好友申请", { exact: true }).waitFor();
  await checkNotice(sheet, recheck);
  await capture(page, "recheck");
  return recheck;
}

export async function interruptedIntroduction(page, state, capture) {
  const note = "可以一起看看桥下的地图吗？";
  let sends = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === postbox) sends++;
  });
  await openCards(page, state);
  const sheet = await compose(page, state, note);

  const id = state.checks.at(-1);
  state.checkUnavailable = true;
  await button(sheet, "发送申请").click();
  const recheck = await interrupted(page, state, sheet, capture);
  state.checkUnavailable = false;
  const start = state.checks.length;
  await recheck.click();
  await button(sheet, "发送申请").waitFor();
  assert(state.checks.length > start);
  assert.equal(state.checks.at(-1), id);
  assert.equal(await sheet.locator("textarea").inputValue(), note);
  assert(await button(sheet, "发送申请").isEnabled());
  assert.equal(sends, 0);
  await capture(page, "retained");
  state.revoked = true;
  await button(sheet, "发送申请").click();
  await sheet.getByRole("alert").filter({ hasText: "本场资料已变化" }).waitFor();
  await button(sheet, "返回").click();
  await page.getByText("这条推荐已失效").waitFor();
  assert(state.failures.includes(404));
  assert.equal(await page.locator(".jd-summary,dialog[open]").count(), 0);
  assert.doesNotMatch(await page.locator(".jd").innerText(), /林禾|桥下的地图/);
  assert.equal(sends, 0);
}

export async function privateCard(page, state, capture) {
  state.private = true;
  await openCards(page, state);
  const front = card(page);
  await cardReason(front, "能帮你什么");
  const text = await front.textContent();
  assert(!text.includes(otherNeed) && !text.includes("也能帮到对方"));
  assert.equal(await front.locator('.sheet-highlights [id$="-needs"]').count(), 0);
  await capture(page, "private");
  const profile = await openProfile(page, "card");
  assert(!(await profile.innerText()).includes(otherNeed));
  assert.equal(await profile.locator("#event-needs").count(), 0);
  await button(profile, "关闭").click();
  const note = "想带路径草图来请教，方便一起看一下吗？";
  const sheet = await compose(page, state, note);
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
  assert.equal(await sheet.getByLabel("申请理由").inputValue(), note);
  assert(!(await sheet.innerText()).includes(otherNeed));
  await capture(page, "introduce");
  await sheet.getByLabel("申请理由").fill(note + "我会带上纸笔。");
  assert.equal(state.topic.attempts.length, 1);
  await button(sheet, "关闭").click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
}

export async function confirmedIntroduction(page, state, capture) {
  await openCards(page, state);
  const note = "想一起试走桥下的小路吗？";
  const sheet = await compose(page, state, note);
  const id = state.checks.at(-1);
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
  state.send = true;
  const reacted = page.waitForResponse(
    (row) => row.ok() && new URL(row.url()).pathname.endsWith("/" + id + "/reaction"),
  );
  await button(sheet, "发送申请").click();
  await reacted;
  await sheet.waitFor({ state: "hidden" });
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].message, note);
  assert.equal(state.sent[0].recommendation_id, id);
  assert.deepEqual(state.reactions, [{ id, reaction: "interested" }]);
  await page.getByText("已向林禾发送申请。").waitFor();
  await capture(page, "confirmed");
}
