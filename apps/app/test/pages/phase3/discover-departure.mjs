import assert from "node:assert/strict";
import { button, nextBatch, openCards } from "./discover-controls.mjs";

async function lastCard(page, state) {
  await openCards(page, state);
  const start = Date.now();
  await button(page, "想认识").click();
  await page.locator(".jr-pending").waitFor();
  await button(page, "再换一批").waitFor();
  return start;
}

export async function waitForDelivery(page, state) {
  state.send = true;
  const start = await lastCard(page, state);
  const queries = state.queries.length;
  await nextBatch(page, async () => {
    await button(page, "再换一批").click();
    await button(page, "撤回并继续").waitFor();
    assert.equal(state.queries.length, queries);
    assert.equal(state.sent.length, 0);
  });
  assert(Date.now() - start >= 3900, "换批不能提前交出请求");
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].message, "");
  assert.equal(state.queries.length, queries + 1);
}

export async function undoBeforePlanet(page, state) {
  await lastCard(page, state);
  await button(page, "去星球找人").click();
  const hold = page.getByRole("dialog", { name: "这条请求还可以撤回" });
  await button(hold, "留在这页").click();
  await page.locator(".jr-pending").waitFor();
  assert.equal(new URL(page.url()).pathname, "/discover");
  await button(page, "搜索想找的人").click();
  state.expectPlanet = true;
  await button(hold, "撤回并继续").click();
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
  await lastCard(page, state);
  state.checkUnavailable = true;
  const queries = state.queries.length;
  await button(page, "再换一批").click();
  await button(page, "撤回并继续").waitFor();
  await page.getByRole("alert").filter({ hasText: "暂时无法核对" }).waitFor();
  assert.equal(state.queries.length, queries);
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
  assert(state.failures.includes(503));
}
