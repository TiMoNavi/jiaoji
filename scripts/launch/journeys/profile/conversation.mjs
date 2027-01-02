import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { button, finish, reserve, shot } from "./common.mjs";

const getMessages = (page) => page.locator(".tp-chat:visible .tp-msg");

export async function record(c, turn, note) {
  const file = c.file("transcript-" + turn.id.slice(0, 2) + ".json");
  let rows = [];
  try {
    rows = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const retained = rows.filter((row) => row.id !== turn.id);
  await writeFile(file, JSON.stringify([...retained, turn], null, 2) + "\n");
  if (note) await c.issue({ ...turn, note });
}

// 只读这次发言之后页面上实际出现的回答，排除问候语、操作进度和旧轮次。
async function replyText(page, opening) {
  return getMessages(page).evaluateAll((messages, first) => {
    const after = first ? 0 : messages.findLastIndex((m) => m.dataset.from === "me") + 1;
    return messages
      .slice(after)
      .flatMap((message) => {
        const parts = message.querySelectorAll(".tp-say, .tp-register-error, .tp-ask header b");
        if (parts.length) return [...parts].map((p) => p.textContent);
        if (message.dataset.from === "wide" && !message.querySelector(".pp-profile-tile"))
          return [message.innerText];
        return [];
      })
      .filter(Boolean)
      .join("\n");
  }, opening);
}

async function receipt(page, profile) {
  const chat = page.locator(".tp-chat:visible");
  const done = button(chat, profile ? "改用手填" : "回到星球").and(page.locator(":enabled"));
  const blocked = page.getByText(/暂时无法确认这段对话的访问权限/);
  try {
    await done
      .or(blocked)
      .first()
      .waitFor({ timeout: profile ? 140000 : 310000 });
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    return "unfinished";
  }
  return (await blocked.isVisible()) ? "blocked" : "ready";
}

async function send(page, submit, module, event) {
  const match = (request) =>
    request.method() === "POST" &&
    /^\/api\/conversations\/[^/]+\/turns$/.test(new URL(request.url()).pathname);
  const [request] = await Promise.all([
    page.waitForRequest(match, { timeout: 35000 }),
    submit.click(),
  ]);
  const data = request.postDataJSON();
  await request.response();
  assert(data.module === module && data.event_id === event, "对话没有使用当前场次或目标助手");
  return data.text;
}

async function outcome(page, profile, opening) {
  const state = await receipt(page, profile);
  if (state === "blocked") {
    const reply = await page.getByText(/暂时无法确认这段对话的访问权限/).innerText();
    return { reply, note: "回答尚无法查看，页面提示对话权限核对失败。" };
  }
  const chat = page.locator(".tp-chat:visible");
  const reply = await replyText(page, opening);
  if (state === "unfinished")
    return { reply, note: "等到这一步结束仍未看到完整回答，换手填继续。" };
  const failed =
    (await chat.locator(".tp-register-error").last().isVisible()) ||
    (!reply && !(await chat.locator(".pp-profile-tile").count()));
  const note = failed ? "这轮对话没有正常完成，网页没有给出可继续使用的回答。" : "";
  return { reply, note };
}

export async function turn(c, { role, id, submit, caption, text }) {
  const page = await c.page(role);
  const profile = role === "maker";
  await reserve(c, id);
  const start = Date.now();
  const prompt = await send(page, submit, profile ? "profile" : "people", c.state.hack.id);
  if (text) assert(prompt === text, "网页送出的发言与本人原话不一致");
  const { reply, note } = await outcome(page, profile, !text);
  const failed = !!note;
  const answer = { id, prompt, reply, ms: Date.now() - start };
  await finish(c, id, failed ? "failed" : "done");
  const issue = failed && !text ? "开场文字由网页自动发送。" + note : note;
  await record(c, answer, issue);
  await shot(c, role, id, failed ? note : caption);
  return { failed, answer };
}

export async function speak(c, id, text, caption) {
  const page = await c.page("maker");
  const chat = page.locator(".tp-chat:visible");
  const composer = chat.locator(".tp-composer textarea:not([aria-hidden]):visible").first();
  await composer.fill(text);
  return turn(c, { role: "maker", id, text, caption, submit: button(chat, "发送") });
}
