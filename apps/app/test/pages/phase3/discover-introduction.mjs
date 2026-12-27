import assert from "node:assert/strict";
import { eventId } from "../fixtures.mjs";
import { origin } from "./backend.mjs";
const button = (owner, name) => owner.getByRole("button", { name, exact: true });

async function compose(page, draft) {
  await page.goto(origin + "/discover?event=" + eventId + "&via=discover");
  const card = page.getByRole("article", { name: "林禾", exact: true });
  await card.locator('.jd-summary img[src*="?event_id="]').waitFor();
  await button(card, "想认识").click();
  const sheet = page.locator("dialog[open]");
  await button(sheet, "查看我的画像").waitFor();
  await sheet.locator("textarea").fill(draft);
  await button(sheet, "检查留言并继续").click();
  await button(sheet, "确认发送").waitFor();
  return sheet;
}

async function checkNotice(sheet, recheck) {
  const text = await sheet.getByRole("alert").locator("p").boundingBox();
  const button = await recheck.boundingBox();
  assert(text && button && button.y - text.y - text.height >= 12);
  assert(button.height >= 44);
}

export async function interruptedIntroduction(page, state, capture) {
  const note = "可以一起看看桥下的地图吗？";
  let sends = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/contacts/requests") sends++;
  });
  const sheet = await compose(page, note);
  const id = state.checks.at(-1);
  state.checkUnavailable = true;
  await button(sheet, "确认发送").click();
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
  state.checkUnavailable = false;
  const start = state.checks.length;
  await recheck.click();
  await button(sheet, "检查留言并继续").waitFor();
  assert(state.checks.length > start);
  assert.equal(state.checks.at(-1), id);
  assert.equal(await sheet.locator("textarea").inputValue(), note);
  assert.equal(await button(sheet, "确认发送").count(), 0);
  assert.equal(sends, 0);
  await capture(page, "retained");
  await button(sheet, "检查留言并继续").click();
  state.revoked = true;
  await button(sheet, "确认发送").click();
  await page.getByText("这条推荐已失效").waitFor();
  assert(state.failures.includes(404));
  assert.equal(await page.locator(".jd-summary,dialog[open]").count(), 0);
  assert.doesNotMatch(await page.locator(".jd").innerText(), /林禾|桥下的地图/);
  assert.equal(sends, 0);
}
