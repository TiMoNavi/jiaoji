import assert from "node:assert/strict";
import { eventId } from "../fixtures.mjs";
import { button, click, link, pause, show } from "./scenes/browser.mjs";
import { site } from "./scenes/stage.mjs";
import { note, mailbox } from "./meeting-data.mjs";

const exact = (scope, text) => scope.getByText(text, { exact: true });
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const mail = (page) => page.locator('.mail-card[aria-current="true"]');

async function pending(page, state, snap, label) {
  const { data } = state;
  const row = mail(page);
  await exact(row, note).waitFor();
  await exact(row, label === "sent" ? "已发送" : "待处理").waitFor();
  const name = label === "sent" ? data.peer.name : data.owner.display_name;
  await exact(row, name).waitFor();
  assert(!state.accepted);
  await show(page, row, 1800);
  if (label === "received") {
    const reason = row.locator(".mail-reason p");
    await reason.waitFor();
    assert.equal(await reason.innerText(), state.received);
    await exact(row, "做过").waitFor();
    await exact(row, "能帮忙").waitFor();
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
  const sheet = dialog(page, "发送介绍请求");
  await button(sheet, "查看我的画像").waitFor();
  const input = sheet.getByRole("textbox");
  await input.fill(note);
  await show(page, input, 1650);
  await snap(page, "note");
  await click(button(sheet, "检查留言并继续"));
  const send = button(sheet, "确认发送");
  await show(page, send, 1500);
  await snap(page, "confirm");
  assert(!state.application);
  const before = state.lookups.length;
  await click(send);
  const inbox = link(sheet, "查看收件箱");
  await show(page, inbox, 1250);
  assert(state.application && state.lookups.length > before);
  await click(inbox);
  await pending(page, state, snap, "sent");
}

// 遮罩只注入这段录制的两个测试页面。交换后仍核对真实渲染的测试值，不把它录进任何一帧。
export async function protectRecording(page) {
  const content = `
    .mail-card .mail-channels > :not(strong), .pp-shared-channels,
    .profile-document #contact, img[alt*="二维码"] { display: none !important; }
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
  const value = exact(exchange, mailbox[other]);
  await value.waitFor({ state: "attached" });
  assert(await value.isHidden());
  await exact(mail(page), "已连接").waitFor();
  assert(!(await exchange.textContent()).includes(mailbox[role]));
  assert(!(await page.locator("body").innerText()).includes("@exchange.example.test"));
  await show(page, exchange, 2050);
  await snap(page, "connected-" + role);
}

async function accept(page, state, snap) {
  await pending(page, state, snap, "received");
  await click(button(mail(page), "查看画像"));
  const panel = dialog(page, state.data.owner.display_name + "的画像");
  await panel.locator(".profile-document").waitFor();
  assert.equal(await panel.locator(".profile-document #contact").count(), 0);
  await concealed(page);
  await pause(page, 1850);
  await snap(page, "requester");
  await click(button(panel, "同意，交换联系方式"));
  const confirm = button(panel, "确认同意并交换");
  await show(page, confirm, 1750);
  assert(!state.accepted);
  await concealed(page);
  await snap(page, "accept");
  await click(confirm);
  await connected(page, snap, "peer");
  assert(state.accepted);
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
