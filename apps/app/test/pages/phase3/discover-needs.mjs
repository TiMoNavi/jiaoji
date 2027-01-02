import assert from "node:assert/strict";
import { button, exact, nextBatch, openCards, openDrawer, sheet } from "./discover-controls.mjs";
async function needs(page) {
  const side = await openDrawer(page);
  await button(side, "编辑本场需要").click();
  await sheet(page).locator(".jd-needs").waitFor();
}

async function save(page) {
  await nextBatch(page, () => button(sheet(page), "保存到本场").click());
  await sheet(page).waitFor({ state: "hidden" });
  await needs(page);
}

async function checkAudience(page, members) {
  const scope = sheet(page);
  const shared = "同场成员能在卡片和完整画像里看到，推荐理由也可引用。";
  const hidden = "只用于推荐排序，不展示给其他人。";
  await exact(scope, "请勿填写联系方式。公开主页、长图和分享预览都不显示本场需要。").waitFor();
  await exact(scope, members ? shared : hidden).waitFor();
  assert.equal(await exact(scope, members ? hidden : shared).count(), 0);
}

export async function write(page, state, capture) {
  const forum = state.test.event.home.template_id === "forum";
  await openCards(page, state);
  await needs(page);
  await button(sheet(page), "写一条需要").click();
  const defaults = forum ? "只用于推荐" : "本场成员可见";
  assert.equal(await button(sheet(page), defaults).getAttribute("aria-pressed"), "true");
  const value = "想请人试走桥下的小路，看看岔口标得清不清楚。";
  await sheet(page).locator("textarea").fill(value);
  await checkAudience(page, !forum);
  await capture(page, forum ? "forum-default" : "members-default");
  if (!forum) await button(sheet(page), "只用于推荐").click();
  await checkAudience(page, false);
  await save(page);
  const item = state.needs.items.at(-1);
  assert.equal(item.visibility, "recommendation_only");
  assert.equal(item.text, value);
  assert(!decodeURIComponent(page.url()).includes(value));
  assert.equal(await sheet(page).locator(".jd-needs li").count(), 2);
  if (forum) return;
  await capture(page, "needs");
  const row = sheet(page).locator(".jd-needs li").last();
  await button(row, "编辑").click();
  await sheet(page).locator("textarea").fill("想找人帮我调整折页的排版。");
  await button(sheet(page), "本场成员可见").click();
  await checkAudience(page, true);
  await save(page);
  assert.equal(item.visibility, "members");
  assert.equal(item.text, "想找人帮我调整折页的排版。");
  await capture(page, "edited");
  await button(row, "停止这条").click();
  await capture(page, "stop");
  await nextBatch(page, () => button(sheet(page), "确认停止").click());
  await needsAfterStop(page, state, capture);
}

async function needsAfterStop(page, state, capture) {
  await sheet(page).waitFor({ state: "hidden" });
  await needs(page);
  await exact(sheet(page), "已停止").waitFor();
  const item = state.needs.items.at(-1);
  assert.equal(item.status, "stopped");
  assert.equal(item.version, 3);
  assert.deepEqual(
    state.edits.map((row) => row.method),
    ["POST", "PATCH", "POST"],
  );
  assert.equal(await page.locator(".jd-direction option[value='" + item.id + "']").count(), 0);
  await capture(page, "stopped");
}

export async function expired(page, state, capture) {
  await page.getByRole("button", { name: /^我需要/ }).click();
  const panel = sheet(page);
  await panel.locator(".jd-needs").waitFor();
  await exact(panel, "已过期").waitFor();
  await exact(panel, state.needs.items[0].text).waitFor();
  await capture(page, "expired");
  for (const label of ["写一条需要", "编辑", "停止这条"])
    assert.equal(await button(panel, label).count(), 0);
  assert.equal(state.edits.length + state.reactions.length + state.sent.length, 0);
}

export async function visibility(page, state, capture) {
  await openCards(page, state);
  for (const [label, value] of [
    ["只给推荐用", "recommendation_only"],
    ["同场的人能看到", "members"],
  ]) {
    const side = await openDrawer(page);
    const option = button(side, label);
    assert.equal(await option.getAttribute("aria-pressed"), "false");
    await nextBatch(page, () => option.click());
    assert.equal(state.needs.items[0].visibility, value);
    assert.equal(state.edits.at(-1).method, "PATCH");
    const next = await openDrawer(page);
    assert.equal(await button(next, label).getAttribute("aria-pressed"), "true");
    if (value === "recommendation_only") await capture(page, "need-private");
    await button(next, "好了").click();
    await next.waitFor({ state: "hidden" });
  }
  assert.equal(state.needs.items.length, 1);
  assert.equal(state.needs.items[0].version, 3);
}
