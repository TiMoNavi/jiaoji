import assert from "node:assert/strict";
import { button, card, nextBatch, openCards } from "./discover-controls.mjs";
import { compose } from "./discover-introduction.mjs";

const note = "想聊聊如何把散步路线画得更容易看懂。";

export async function waitForDelivery(page, state) {
  await openCards(page, state);
  const form = await compose(page, state, note);
  const queries = state.queries.length;
  assert.equal(state.sent.length, 0);
  assert.equal(await page.locator(".jd-summary").count(), 1);
  assert.equal(await button(page, "再换一批").count(), 0);
  state.send = true;
  await button(form, "发送申请").click();
  await button(page, "补一句").waitFor();
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].message, note);
  await nextBatch(page, () => button(page, "再换一批").click());
  assert.equal(state.queries.length, queries + 1);
  await page.getByText("这一批看完了", { exact: true }).waitFor();
  assert.equal(await card(page).count(), 0);
  assert.equal(state.sent.length, 1);
}

export async function undoBeforePlanet(page, state) {
  await openCards(page, state);
  const form = await compose(page, state, note);
  await page.keyboard.press("Escape");
  await form.waitFor({ state: "hidden" });
  await card(page).waitFor();
  assert.equal(new URL(page.url()).pathname, "/discover");
  state.expectPlanet = true;
  await button(page, "搜索想找的人").click();
  await page.waitForURL((url) => url.pathname === "/find");
  const planet = page.locator('.find-planet[data-ready="true"]');
  await planet.locator(".find-caption").filter({ hasText: "未向你开放本场名单" }).waitFor();
  assert.equal(await planet.locator(".ev-orb-dot").count(), 24);
  assert.equal(await planet.locator(".find-star").count(), 0);
  assert(await planet.getByLabel("输入框", { exact: true }).isEditable());
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
}

export async function stayOnFailure(page, state) {
  await openCards(page, state);
  const form = await compose(page, state, note);
  const queries = state.queries.length;
  state.checkUnavailable = true;
  const errors = state.failures.length;
  await button(form, "发送申请").click();
  await form.getByRole("alert").filter({ hasText: "暂时无法核对" }).waitFor();
  assert.deepEqual(state.failures.slice(errors), [503]);
  await button(form, "返回").click();
  await card(page).waitFor();
  assert.equal(state.queries.length, queries);
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
}
