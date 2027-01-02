import assert from "node:assert/strict";
import { button, capture, observation, text } from "./casual/shared.mjs";

export { admissionErrors } from "./casual/admission.mjs";
export { accessErrors } from "./casual/access.mjs";
export { trouble } from "./casual/trouble.mjs";

const prompt = "想办一场南桥夜市散步，周六晚上七点在南桥北口见，能帮我理一理安排吗？";
const id = "08-silence";

async function sendOnce(c, page, chat) {
  const input = chat.locator(".tp-composer textarea:not([aria-hidden]):visible").first();
  await input.fill(prompt);
  await capture(c, "host", "08-question", "准备请助手一起办夜市散步", input);
  // 只有主代理刚确认本轮 LibreChat 已停时才可发送一次。重跑也要重新核对。
  assert.equal(c.ai, true, "需要主代理允许本次对话");
  assert.equal(c.state.silenceReady, true, "请主代理先确认本轮 LibreChat 已暂停");
  c.state.silenceReady = false;
  await c.save();
  const started = Date.now();
  const [request] = await Promise.all([
    page.waitForRequest(
      (item) =>
        item.method() === "POST" &&
        /^\/api\/conversations\/[^/]+\/turns$/u.test(new URL(item.url()).pathname),
    ),
    button(chat, "发送").click(),
  ]);
  assert.equal(request.postDataJSON().text, prompt);
  const response = await request.response();
  assert.ok(response?.ok(), "本轮提问未获对话服务接收，不能按助手无回应记录");
  assert.match(response.headers()["content-type"] ?? "", /^text\/event-stream\b/iu);
  const mine = chat.locator('.tp-msg[data-from="me"]').last();
  await text(mine, prompt).waitFor();
  return started;
}

async function record(c, chat, started) {
  const mine = chat.locator('.tp-msg[data-from="me"]').last();
  const line = mine.locator('xpath=following-sibling::*[@data-from="ai"]');
  const feedback = line.locator(".tp-register-error, .tp-say").first();
  try {
    await feedback.waitFor({ timeout: 255000 });
  } catch (error) {
    await c.shot("host", id, "等待结束时页面仍然没有反馈");
    await c.issue({
      id,
      prompt,
      reply: "",
      note: "未看到助手回复，也没有错误提示。",
      ms: Date.now() - started,
    });
    throw error;
  }
  const ms = Date.now() - started;
  const reply = await feedback.textContent();
  const failure = await feedback.evaluate((node) => node.classList.contains("tp-register-error"));
  const note = failure
    ? "没有收到 AI 正文。记录的是页面显示的中断提示。"
    : "暂停依赖期间仍出现了助手正文。";
  await capture(c, "host", id, note, feedback);
  await c.issue({ id, prompt, reply, note, ms });
  assert.ok(failure && reply.trim(), "没有复现 AI 无回应");
  assert.doesNotMatch(reply, /登录.*过期|无权|频繁|请求过多/u);
  return reply;
}

async function manual(c, page, chat, reply) {
  const direct = button(chat, "直接填表");
  await direct.click();
  const form = page.locator(".ce-flow");
  await text(form, "办什么活动？").waitFor();
  await form
    .locator(".ce-types")
    .getByRole("button", { name: /^休闲局/u })
    .click();
  await button(form, "下一步").click();
  const field = form.getByLabel("活动叫什么", { exact: true });
  await field.fill("南桥夜市散步");
  await capture(c, "host", "08-manual", "改用直接填表，能继续手写活动，未发布", field);
  await observation(c, id, reply, "直接填表");
}

export async function silence(c) {
  assert.ok(c.ai === true && c.state.silenceReady === true, "请主代理核准对话并暂停独立依赖");
  const page = await c.login("host", "/organizer/new/chat");
  const chat = page.locator(".tp-chat");
  await button(chat, "直接填表").waitFor();
  const started = await sendOnce(c, page, chat);
  const reply = await record(c, chat, started);
  await manual(c, page, chat, reply);
}
