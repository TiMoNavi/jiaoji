import assert from "node:assert/strict";
import { eventId } from "../fixtures.mjs";
import { origin } from "./backend.mjs";

export const start = origin + "/discover?event=" + eventId + "&via=";
export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const link = (scope, name) => scope.getByRole("link", { name, exact: true });
export const exact = (scope, text) => scope.getByText(text, { exact: true });
export const query = (page) => new URL(page.url()).searchParams;
export const teamRoute = (state) => "team&activity=" + state.board + "&team=" + state.teamId;
export const card = (page) => button(page, "看林禾的完整画像");
export const avatar = (page) => card(page).locator('.jd-photo img[src*="?event_id="]');
export const drawer = (page) => page.locator("dialog.jd-drawer[open]");
export const sheet = (page) => page.locator("dialog.jd-dialog[open]");

export async function cardReason(row, title, expected, limit = 30) {
  const reason = row.locator(".person-sheet .jd-reason");
  const heading = reason.locator("b").filter({ hasText: title });
  await heading.waitFor();
  assert.equal(await heading.evaluate((node) => node.firstChild.textContent.trim()), "为什么是 TA");
  const text = await reason.evaluate((node) => node.lastChild.textContent.trim());
  assert(
    text && [...text].length <= limit && !text.endsWith("…"),
    "推荐理由应完整且不超过 " + limit + " 字",
  );
  if (expected !== undefined) assert.equal(text, expected);
}

export async function openDrawer(page) {
  await button(page, "筛选、设置和想认识我的人").click();
  const panel = drawer(page);
  await panel.waitFor();
  return panel;
}
export function nextBatch(page, action) {
  const path = "/api/match/events/" + eventId + "/";
  const response = page.waitForResponse((row) => {
    const { pathname } = new URL(row.url());
    return (
      row.ok() &&
      row.request().method() === "GET" &&
      pathname.startsWith(path) &&
      (pathname === path + "discover" || pathname.endsWith("/people"))
    );
  });
  return Promise.all([response, action()]);
}

export async function apply(page, load = false) {
  const panel = drawer(page);
  const submit = () => button(panel, "好了").click();
  if (load) await nextBatch(page, submit);
  else await submit();
  await panel.waitFor({ state: "hidden" });
}

export async function entrances(page, enabled) {
  const expected = Number(enabled);
  assert.equal(await button(page, "搜索想找的人").count(), expected);
  assert.equal(await page.getByRole("textbox", { name: "问问云朵" }).count(), expected);
  assert.equal(await button(page, "点一下问这个人，长按进星球找人").count(), expected);
}

export async function firstCard(page, state) {
  await avatar(page).waitFor();
  assert.equal(await page.locator(".jd-face").count(), 1);
  assert.equal(await avatar(page).getAttribute("src"), state.peer.owner.avatar.src);
  const enabled = state.test.event.home.assistants?.people === true;
  await entrances(page, enabled);
  if (enabled && !state.welcomed) {
    await button(page, "开始看").click();
    state.welcomed = true;
  }
  await page.locator(".jd-yes:enabled").waitFor();
  const detail = state.records.get(state.checks.at(-1));
  await cardReason(card(page), "为什么是 TA", detail.brief.reason);
  assert(state.mailReads > 0);
}

export async function openCards(page, state, via = "discover") {
  await page.goto(start + via);
  await firstCard(page, state);
}

export async function verifyNoPeople(page, state) {
  await nextBatch(page, () => button(page, "再换一批").click());
  const panel = await openDrawer(page);
  await button(panel, "人物").click();
  await apply(page);
  await exact(page, "这个方向暂时没有合适的结果").waitFor();
  assert.equal(await card(page).count(), 0);
  assert(state.revoked || state.dismissed);
}

export async function openProfile(page, source) {
  const zone = card(page).locator(source === "avatar" ? ".jd-photo" : ".jd-reason");
  await zone.click();
  const panel = page.locator("dialog.paper-drawer[open]");
  await panel.locator(".profile-document").waitFor();
  return panel;
}
