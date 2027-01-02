import assert from "node:assert/strict";
import { button, dialog, enter, finish, journal, mark, reserve, shot } from "./common.mjs";
import { record } from "./conversation.mjs";
import { findMaker, slide } from "./discovery.mjs";
import { outgoing } from "./inbox.mjs";
import { messages } from "./people.mjs";

async function sent(c, role) {
  const data = await c.read(role, "/api/contacts/inbox");
  const rows = data.outgoing.filter(
    (row) => row.event_id === c.state.hack.id && row.targetName === c.names.maker,
  );
  if (!rows.length) return false;
  assert.equal(rows.length, 1, "同场同一人有多份申请");
  const [row] = rows;
  assert(row.message === messages[role] && row.recommendation_id, "已有申请与这次的理由或来源不符");
  assert(row.status === "pending" || row.status === "sent", "申请已被处理，不能重发");
  assert(
    !data.contacts.some((person) => person.grant_id === row.id),
    "申请尚未同意却能看到联系方式",
  );
  return true;
}

// 申请窗有自动起草的条件分支，不点选话题和“换一种说法”。
async function open(c, role, page) {
  const id = "05-" + role + "-opening";
  await reserve(c, id);
  const start = Date.now();
  await slide(page, 1);
  const form = dialog(page, "好友申请");
  await form.getByRole("heading", { name: "想认识" + c.names.maker }).waitFor();
  const status = form
    .locator(".jj-opening-ai span")
    .filter({ hasText: /选一个|按你写的发|写好了|暂时|资料有变化/ });
  await status.waitFor({ timeout: 90000 });
  const hint = await status.innerText();
  if (hint.includes("写好了") || hint.includes("AI 暂时")) {
    const selected = form.locator(".jj-opening-topics [aria-pressed=true]");
    const prompt = (await selected.count()) ? await selected.innerText() : "";
    const reply = (await form.getByLabel("申请理由").inputValue()) || hint;
    const note = hint.includes("AI 暂时") ? "自动起草未完成，申请人改用手写。" : "";
    await record(c, { id, prompt, reply, ms: Date.now() - start }, note);
  }
  await finish(c, id, "opened");
  await shot(c, role, id, c.names[role] + "右滑林禾的卡片打开申请窗。", form.locator("h2"));
  return form;
}

async function send(c, role, page, target, form) {
  const reason = form.getByLabel("申请理由", { exact: true });
  await reason.fill(messages[role]);
  await shot(
    c,
    role,
    "05-" + role + "-writing",
    c.names[role] + "写下想和林禾一起做的事。",
    reason,
  );
  assert(!(await sent(c, role)), "还没点发送就产生了申请");
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/contacts/requests" &&
        res.request().method() === "POST",
    ),
    button(form, "发送申请").click(),
  ]);
  assert(response.ok(), "申请没有发出，请核对网页提示");
  const body = response.request().postDataJSON();
  assert(
    body.event_id === c.state.hack.id && body.target_id === target.id,
    "申请送往了别的场次或成员",
  );
  assert(
    body.recommendation_id === target.recommendation_id && body.message === messages[role],
    "发出的申请和卡片或留言不符",
  );
  await form.waitFor({ state: "hidden" });
  const receipt = page.getByText("已向" + c.names.maker + "发送申请。", { exact: true });
  await receipt.waitFor();
  await shot(c, role, "05-" + role + "-sent", c.names[role] + "看到申请发送成功的提示。");
  assert(await sent(c, role), "发件箱里找不到对应申请");
}

export async function request(c, role) {
  const key = role + "Requested";
  if (journal(c)[key]) return;
  assert(c.ai === true, "申请窗可能自动起草，须由主代理运行");
  const landing = await enter(c, role);
  if (!(await sent(c, role))) {
    assert(!journal(c).calls["05-" + role + "-opening"], "申请窗已经打开过，请先核对未发出的草稿");
    const { page, target } = await findMaker(c, role, landing);
    const card = button(page, "看" + c.names.maker + "的完整画像");
    await shot(c, role, "05-" + role + "-choice", c.names[role] + "准备向林禾申请好友。", card);
    const form = await open(c, role, page);
    await send(c, role, page, target, form);
  }
  await outgoing(
    c,
    role,
    "05-" + role + "-outgoing",
    c.names[role] + "在发出的申请中看到留言，联系方式仍未解锁。",
  );
  await mark(c, key);
}
