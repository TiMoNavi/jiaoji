import assert from "node:assert/strict";
import { button, card, openCards, openProfile } from "./discover-controls.mjs";
import { otherNeed } from "./discover-fixtures.mjs";
import { postbox } from "./discover-requests.mjs";

async function compose(page, draft) {
  await button(page, "附一句话").click();
  const panel = page.locator("dialog[open]");
  await panel.getByLabel("打招呼的话").fill(draft);
  await button(panel, "告诉 TA").click();
  await button(panel, "确认发送").waitFor();
  return panel;
}

async function checkNotice(sheet, recheck) {
  const text = await sheet.getByRole("alert").locator("p").boundingBox();
  const button = await recheck.boundingBox();
  assert(text && button && button.y - text.y - text.height >= 12);
  assert(button.height >= 44);
}

async function interrupted(page, state, sheet, capture) {
  const recheck = button(sheet, "重新核对");
  await recheck.waitFor();
  assert(state.failures.includes(503));
  assert.match(await sheet.innerText(), /介绍没有发出，留言已保留/);
  assert.doesNotMatch(await sheet.innerText(), /已失效|林禾/);
  assert.equal(await sheet.locator("textarea,.pp-preview").count(), 0);
  await page.locator(".jd-summary").waitFor({ state: "hidden" });
  await sheet.getByText("发送介绍请求", { exact: true }).waitFor();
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
  const sheet = await compose(page, note);

  const id = state.checks.at(-1);
  state.checkUnavailable = true;
  await button(sheet, "确认发送").click();
  const recheck = await interrupted(page, state, sheet, capture);
  state.checkUnavailable = false;
  const start = state.checks.length;
  await recheck.click();
  await button(sheet, "告诉 TA").waitFor();
  assert(state.checks.length > start);
  assert.equal(state.checks.at(-1), id);
  assert.equal(await sheet.locator("textarea").inputValue(), note);
  assert.equal(await button(sheet, "确认发送").count(), 0);
  assert.equal(sends, 0);
  await capture(page, "retained");
  await button(sheet, "告诉 TA").click();
  await button(sheet, "确认发送").waitFor();
  state.revoked = true;
  await button(sheet, "确认发送").click();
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
  await front.locator(".jd-reason b").filter({ hasText: "能帮你什么" }).waitFor();
  const text = await front.innerText();
  assert(!text.includes(otherNeed) && !text.includes("也能帮到对方"));
  assert.equal(await front.locator(".jd-field").filter({ hasText: "想找" }).count(), 0);
  await capture(page, "private");
  const profile = await openProfile(page, "card");
  assert(!(await profile.innerText()).includes(otherNeed));
  assert.equal(await profile.locator(".pp-person-event").count(), 0);
  await button(profile, "回到刷卡片").click();
  const note = "想带路径草图来请教，方便一起看一下吗？";
  const sheet = await compose(page, note);
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
  assert((await sheet.innerText()).includes(note));
  assert(!(await sheet.innerText()).includes(otherNeed));
  await capture(page, "introduce");
  await button(sheet, "返回修改").click();
  assert.equal(await sheet.getByLabel("打招呼的话").inputValue(), note);
  await button(sheet, "先不发").click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
}

export async function confirmedIntroduction(page, state, capture) {
  await openCards(page, state);
  const note = "想一起试走桥下的小路吗？";
  const sheet = await compose(page, note);
  const id = state.checks.at(-1);
  assert.equal(state.sent.length, 0);
  assert.equal(state.reactions.length, 0);
  state.send = true;
  const reacted = page.waitForResponse(
    (row) => row.ok() && new URL(row.url()).pathname.endsWith("/" + id + "/reaction"),
  );
  await button(sheet, "确认发送").click();
  await reacted;
  await sheet.waitFor({ state: "hidden" });
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].message, note);
  assert.equal(state.sent[0].recommendation_id, id);
  assert.deepEqual(state.reactions, [{ id, reaction: "interested" }]);
  await page.getByText("已告诉林禾，并附上了你的话。").waitFor();
  await capture(page, "confirmed");
}
