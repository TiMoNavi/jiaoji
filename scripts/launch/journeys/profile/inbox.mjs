import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { button, center, dialog, enter, journal, mark, shot } from "./common.mjs";
import { messages } from "./people.mjs";

const inbox = (c) => "/inbox?event_id=" + c.state.hack.id;
const news = (c, role) => c.read(role, "/api/events/" + c.state.hack.id + "/notifications");
const email = (role) => "harbor-" + role + "@example.invalid";

async function mailCard(page, name) {
  await page.locator('.mail-list[aria-busy="false"]').waitFor();
  const person = page.getByRole("heading", { name, exact: true });
  const row = page.locator(".mail-card").filter({ has: person });
  await center(row);
  return row;
}

async function pending(row, other, sender) {
  const note = row.locator(".mail-note").filter({ hasText: messages[sender] });
  await note.waitFor();
  assert.equal((await note.innerText()).trim(), messages[sender]);
  const body = await row.innerText();
  assert(!body.includes(email(other)), "未同意就展示了对方的联系方式");
  assert.equal(await row.locator(".jj-friend-channels").count(), 0);
}

export async function outgoing(c, role, id, caption) {
  const page = await enter(c, role, inbox(c) + "&tab=outgoing");
  const row = await mailCard(page, c.names.maker);
  await row.getByText("已发送", { exact: true }).waitFor();
  await pending(row, "maker", role);
  await shot(c, role, id, caption, row.locator(".mail-note"));
}

async function waitForNotice(c) {
  const until = Date.now() + 30000;
  do {
    const { items } = await news(c, "maker");
    if (items.some((row) => row.kind === "introduction" && !row.read_at)) return;
    await pause(700);
  } while (Date.now() < until);
  throw new Error("30 秒内还未收到新的好友申请通知，请核对本场通知投递");
}

async function throughNotice(c, role, page) {
  const key = "05-" + role + "-notice";
  if (journal(c).pictures[key]) return enter(c, "maker", inbox(c));
  await waitForNotice(c);
  await button(page, "全部通知").click();
  const note = page
    .locator(".mh-news-center .mh-news-item")
    .filter({ hasText: "去收件箱看看谁想认识你", has: page.locator(".mh-news-unread") })
    .first();
  await shot(c, "maker", key, "林禾在活动通知里看见新的好友申请。", note);
  await note.click();
  await page.waitForURL(
    (url) => url.pathname === "/inbox" && url.searchParams.get("event_id") === c.state.hack.id,
  );
  return page;
}

async function requestRow(c, role) {
  const data = await c.read("maker", "/api/contacts/inbox");
  const matches = data.incoming.filter(
    (row) => row.event_id === c.state.hack.id && row.requesterName === c.names[role],
  );
  assert.equal(matches.length, 1, "本场收到的对应申请数不符");
  const [row] = matches;
  assert(row.message === messages[role], "收件人看到的申请理由不符");
  const shared = data.contacts.some((entry) => entry.grant_id === row.id);
  assert.equal(shared, row.status === "accepted", "同意状态与联系方式开放范围不一致");
  return row;
}

async function decide(c, role, row, item) {
  const accept = role === "partner";
  const page = await c.page("maker");
  const path = "/api/contacts/requests/" + item.id;
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => new URL(res.url()).pathname === path && res.request().method() === "PATCH",
    ),
    button(row, accept ? "同意" : "先放着").click(),
  ]);
  assert(response.ok(), "未能确认申请处理结果");
  const body = response.request().postDataJSON();
  assert(accept ? body.decision === "accepted" : body.action === "defer", "处理的动作不符");
  const expected = accept ? "accepted" : "pending";
  assert.equal((await response.json()).status, expected);
  const receipt = accept
    ? row.getByText("已是好友", { exact: true })
    : row.locator(".mail-deferred");
  await receipt.waitFor();
  const caption = accept
    ? "林禾同意陈屿的申请，双方已成为好友。"
    : "林禾选择先放着，页面提示乔麦不会收到提醒。";
  await shot(c, "maker", "05-" + role + "-handled", caption, receipt);
  assert.equal((await requestRow(c, role)).status, expected);
  await mark(c, role + "Handled");
}

async function handle(c, role) {
  if (journal(c)[role + "Handled"]) return;
  const landing = await enter(c, "maker");
  const item = await requestRow(c, role);
  if (role === "partner" && item.status === "accepted") return mark(c, role + "Handled");
  assert.equal(item.status, "pending");
  const page = await throughNotice(c, role, landing);
  const row = await mailCard(page, c.names[role]);
  await row.getByText("TA 想认识你", { exact: true }).waitFor();
  await pending(row, role, role);
  await shot(
    c,
    "maker",
    "05-" + role + "-received",
    "林禾读到" + c.names[role] + "写的好友申请。",
    row.locator(".mail-note"),
  );
  await decide(c, role, row, item);
}

async function contacts(c, role, other) {
  const page = await enter(c, role, inbox(c));
  await page.locator('.mail-list[aria-busy="false"]').waitFor();
  await button(page.locator(".mail-tabs"), "好友").click();
  const row = await mailCard(page, c.names[other]);
  const channels = row.locator(".jj-friend-channels");
  await channels.waitFor();
  assert((await channels.innerText()).includes(email(other)), "好友栏未展示对方允许的邮箱");
  const caption = c.names[role] + "能看到" + c.names[other] + "分享给好友的邮箱。";
  await shot(c, role, "05-" + role + "-friends", caption, channels);
  await button(row, "完整画像").click();
  const detail = dialog(page, c.names[other] + "的完整画像");
  await button(detail.locator(".jj-contact-bar"), "看联系方式").click();
  const links = detail.locator("#contact .contact-links");
  await links.waitFor();
  assert((await links.innerText()).includes(email(other)), "完整画像和好友栏里的联系方式不符");
  await shot(c, role, "05-" + role + "-contact", "从完整画像跳到联系我，" + caption, links);
}

export async function approve(c) {
  if (journal(c).bothContacts) return;
  await handle(c, "partner");
  await contacts(c, "maker", "partner");
  await contacts(c, "partner", "maker");
  await mark(c, "bothContacts");
}

export async function defer(c) {
  if (journal(c).pendingChecked) return;
  await handle(c, "later");
  await outgoing(c, "later", "05-still-sent", "乔麦只看到已发送，无法查看林禾的邮箱。");
  const { items } = await news(c, "later");
  assert(
    !items.some((item) => item.kind === "introduction_result"),
    "暂放后申请人却收到了处理结果",
  );
  const data = await c.read("later", "/api/contacts/inbox");
  assert(!data.contacts.some((peer) => peer.name === c.names.maker), "暂放后两人却已成为好友");
  await mark(c, "pendingChecked");
}
