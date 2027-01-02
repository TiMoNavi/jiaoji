import assert from "node:assert/strict";
import { eventId } from "../fixtures.mjs";
import { button, click, pause, show } from "./scenes/browser.mjs";
import { site } from "./scenes/stage.mjs";
import { note, mailbox } from "./meeting-data.mjs";
import { checkMasked, contactPath } from "./meeting-contacts.mjs";

const exact = (scope, text) => scope.getByText(text, { exact: true });
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const mail = (page) => page.locator('.mail-card[aria-current="true"]');

async function pending(page, state, snap, label) {
  const { data } = state;
  const row = mail(page);
  await exact(row, note).waitFor();
  await exact(row, label === "sent" ? "已发送" : "TA 想认识你").waitFor();
  const name = label === "sent" ? data.peer.name : data.owner.display_name;
  await exact(row, name).waitFor();
  assert(!state.accepted);
  await show(page, row, 1800);
  if (label === "received") {
    await exact(row, "做过").waitFor();
    await exact(row, "能帮忙").waitFor();
    assert.equal(await row.locator(".mail-note").textContent(), state.received);
    assert.equal(state.received, note);
    assert(!(await row.innerText()).includes(data.need.rank[0].text));
  }
  await concealed(page);
  await snap(page, label);
}

async function concealed(page) {
  assert.equal(await page.locator(".mail-channels").count(), 0);
  assert(!(await page.locator("body").innerText()).includes("@exchange.example.test"));
}

export async function apply(page, state, snap) {
  const panel = dialog(page, state.data.peer.name + "的完整画像");
  const sheet = dialog(page, "想认识" + state.data.peer.name);
  await exact(sheet, "暂时无法核对话题，你可以自己写，或重新打开申请。").waitFor();
  assert.equal(await sheet.locator(".jj-opening-topics,.jj-opening-basis").count(), 0);
  assert.equal(await button(sheet, "换一种说法").count(), 0);
  const input = sheet.getByRole("textbox");
  const send = button(sheet, "发送申请");
  assert.equal(await input.inputValue(), "");
  assert(await send.isDisabled());
  await input.fill(note);
  await show(page, input, 1650);
  await snap(page, "note");
  assert(await send.isEnabled());
  assert(!state.application);
  const before = state.lookups.length;
  await click(send);
  await sheet.waitFor({ state: "hidden" });
  const status = button(panel, "已申请，等 TA 同意");
  await show(page, status, 1250);
  assert(state.application && state.lookups.length > before);
  await checkMasked(panel);
  await click(status);
  const manage = dialog(page, "已申请，等" + state.data.peer.name + "同意");
  await exact(manage, note).waitFor();
  await button(manage, "补一句").waitFor();
  await button(manage, "撤回申请").waitFor();
  await click(button(manage, "知道了"));
  await click(button(panel, "关闭"));
  await page.goto(site + "/inbox?tab=outgoing&grant_id=" + state.grant);
  await pending(page, state, snap, "sent");
}

// 遮罩只注入这段录制的两个测试页面。交换后仍核对真实渲染的测试值，不把它录进任何一帧。
export async function protectRecording(page) {
  const content = `
    .mail-card .mail-channels > :not(strong), .pp-shared-channels,
    .jj-friend-channels, .qr-list, .profile-document #contact,
    img[alt*="二维码"] { display: none !important; }
    .mail-card .mail-channels::after { content: "演示录屏已隐藏联系方式"; display: block; }
  `;
  await page.addInitScript((css) => {
    const mask = new CSSStyleSheet();
    mask.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, mask];
  }, content);
}

async function connected(page, snap, role) {
  const other = role === "member" ? "peer" : "member";
  const exchange = mail(page).locator(".mail-channels");
  const value = exchange.locator(".jj-friend-channels dd").first();
  await value.waitFor({ state: "attached" });
  assert(await value.isHidden());
  assert((await value.textContent()) === mailbox[other]);
  await exact(mail(page), "已是好友").waitFor();
  assert(!(await exchange.textContent()).includes(mailbox[role]));
  assert(!(await page.locator("body").innerText()).includes("@exchange.example.test"));
  await show(page, exchange, 2050);
  await snap(page, "connected-" + role);
}

async function accept(page, state, snap) {
  await pending(page, state, snap, "received");
  await click(button(mail(page), "完整画像"));
  const panel = dialog(page, state.data.owner.display_name + "的完整画像");
  await panel.locator(".profile-document").waitFor();
  await checkMasked(panel);
  await concealed(page);
  await pause(page, 1850);
  await snap(page, "requester");
  const footer = panel.locator(".paper-actions");
  assert.equal(await footer.locator(".jj-received-note").textContent(), "TA 想认识你" + note);
  await exact(footer, "同意后，双方能看到彼此愿意给好友看的联系方式。").waitFor();
  const agree = button(footer, "同意");
  await show(page, agree, 1750);
  assert(!state.accepted);
  await concealed(page);
  await snap(page, "accept");
  await approveProfile(page, panel, state, agree);
  await click(button(panel, "关闭"));
  await panel.waitFor({ state: "hidden" });
  await connected(page, snap, "peer");
  assert(state.accepted);
}

async function approveProfile(page, panel, state, agree) {
  const path = site + "/api" + contactPath(state.people.owner.id) + "?event_id=" + eventId;
  await Promise.all([
    page.waitForResponse(
      (res) => res.ok() && res.url() === path && res.request().method() === "GET",
    ),
    click(agree),
  ]);
  assert(state.accepted && state.friendRead);
  const bar = panel.locator(".jj-contact-bar");
  await button(bar, "看联系方式").waitFor();
  await button(bar, "解除好友").waitFor();
  assert(!(await bar.textContent()).includes("@exchange.example.test"));
  const value = panel.locator("#contact .contact-links button:not([data-locked])");
  await value.waitFor({ state: "attached" });
  assert(await value.isHidden());
  assert.equal(await value.textContent(), "邮箱：" + mailbox.member);
  assert(!(await page.locator("body").innerText()).includes("@exchange.example.test"));
}

async function report(page, state, snap) {
  const row = mail(page);
  const toggle = button(row, "见面反馈");
  await click(toggle);
  const empty = row.getByRole("radio", { name: "暂不回答", exact: true });
  await empty.waitFor();
  assert(await empty.isChecked());
  const helpful = row.getByRole("radio", { name: "聊了有帮助", exact: true });
  await helpful.check();
  await click(button(row, "保存我的反馈"));
  const saved = exact(row, "已保存，可修改");
  await show(page, saved, 1650);
  assert.equal(state.feedback, "helpful");
  await snap(page, "feedback");
  await click(toggle);
  const path = "/api/match/events/" + eventId + "/meetings/" + state.grant;
  await Promise.all([
    page.waitForResponse(
      (res) => res.request().method() === "GET" && new URL(res.url()).pathname === path,
    ),
    click(toggle),
  ]);
  await helpful.waitFor();
  assert(await helpful.isChecked());
}

export async function exchange(page, peer, state, focus, snap) {
  await peer.goto(site + "/inbox?tab=incoming&grant_id=" + state.grant);
  await focus(peer);
  await accept(peer, state, snap);
  await focus(page);
  await click(button(page, "刷新收件箱"));
  await connected(page, snap, "member");
  await report(page, state, snap);
}
