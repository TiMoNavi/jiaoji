import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import type { AssistantApi } from "../src/gateway";
import { createAgentRuntime } from "../src/index";
import { turnLock } from "../src/replay";

const conversationId = randomUUID();
const userId = randomUUID();
const path = `/conversations/${conversationId}`;
const owner = vi.fn(async () => userId);
const begin = vi.fn(async () => ({ seq: 5, context: [{ role: "assistant", content: "上文" }] }));
const finish = vi.fn(async () => undefined);
const currentModule = vi.fn(async () => "profile");
const store = { create: vi.fn(), owner, module: currentModule, begin, finish };
vi.mock("../src/store", () => ({ createAgentStore: () => store }));

// 用内存记录锁、工具委派和事件顺序，消息流仍走正式的编码、回放和路由。
const records = new Map<string, string>();
const events: { id: string; message: { event: string } }[] = [];
const read = vi.fn(async (key: string) => records.get(key));
const redis = {
  on: vi.fn(),
  connect: vi.fn(),
  quit: vi.fn(),
  get: read,
  async set(key: string, value: string, options: { NX?: boolean }) {
    if (options.NX && records.has(key)) return null;
    records.set(key, value);
    return "OK";
  },
  async del(key: string) {
    return records.delete(key);
  },
  async exists(key: string) {
    return records.has(key);
  },
  async xRange(_: string, start: string) {
    const index = Number(start.slice(1).split("-")[0]);
    return events.slice(index, index + 128);
  },
  async eval(_: string, { keys, arguments: args }: { keys: string[]; arguments: string[] }) {
    if (keys.length === 1) {
      if (records.get(keys[0]!) === args[0]) records.delete(keys[0]!);
      return 0;
    }
    const seq = events.length + 1;
    records.set(keys[0]!, String(seq));
    events.push({ id: `${seq}-0`, message: { event: args[0]! } });
    return seq;
  },
};
vi.mock("redis", () => ({ createClient: () => redis }));

const send = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", send);
  currentModule.mockResolvedValue("profile");
  send.mockResolvedValue(new Response("data: [DONE]\n"));
});
afterEach(() => {
  records.clear();
  events.length = 0;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function appFor(assistants?: AssistantApi) {
  const runtime = await createAgentRuntime(
    {} as Db,
    async () => userId,
    {
      LIBRECHAT_URL: "https://example.invalid",
      LIBRECHAT_API_KEY: randomUUID(),
      LIBRECHAT_ECHO_AGENT_ID: "echo",
      LIBRECHAT_PROFILE_AGENT_ID: "interview",
      LIBRECHAT_EVENT_FACT_AGENT_ID: "schedule",
      LIBRECHAT_PEOPLE_AGENT_ID: "introductions",
      MCP_SERVICE_KEY: randomUUID(),
      REDIS_URL: "redis://example.invalid",
    },
    [],
    assistants,
  );
  const app = new Hono();
  app.onError((error, c) => c.text(error instanceof AppError ? error.code : error.message, 400));
  runtime!.register(app);
  return app;
}

async function submit(app: Hono, text: string, cursor?: string) {
  const response = await app.request(path + "/turns", {
    method: "POST",
    body: JSON.stringify({ text }),
    headers: cursor === undefined ? {} : { "Last-Event-ID": cursor },
  });
  return response.text();
}

function streamed(...deltas: string[]) {
  const chunks = deltas.map(
    (content) => "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n",
  );
  chunks.push('data: {"choices":[{"finish_reason":"length"}]}\n');
  send.mockResolvedValueOnce(new Response(chunks.join("")));
}

function calledWith() {
  const body = send.mock.calls[0]?.[1]?.body;
  return JSON.parse(String(body)) as {
    model: string;
    messages: { role: string; content: string }[];
  };
}

it("只把占位符发给模型，向本人发送保存联系方式提示，按原顺序保留上下文和结束原因", async () => {
  streamed("和你聊聊。", "这一题先放下了，", "你已经往下聊了。了解你的作品。");
  const app = await appFor();
  const output = await submit(app, "邮箱 sender@example.invalid");
  expect(calledWith()).toMatchObject({
    model: "interview",
    messages: [
      { role: "assistant", content: "上文" },
      { role: "user", content: "邮箱 [CONTACT_EMAIL_1]" },
    ],
  });
  expect(output).toContain("ui.save_contact_prompt");
  expect(output).not.toContain("sender@example.invalid");
  expect(output).not.toContain("这一题先放下了");
  expect(output).toContain('"finish_reason":"length"');
  expect(finish).toHaveBeenCalledWith(
    expect.objectContaining({ seq: 6, status: "completed", content: "和你聊聊。了解你的作品。" }),
  );
  expect([...records.keys()]).toEqual([`jiaoji:agent:${conversationId}:seq`]);
  const replay = await app.request(path + "/stream", { headers: { "Last-Event-ID": "2" } });
  expect(await replay.text()).toBe(output.slice(output.indexOf("id: 3\n")));
});

it("画像回答没有可见内容时给出继续聊天的提示", async () => {
  const output = await submit(await appFor(), "还在吗");
  expect(output).toContain("我们继续聊刚才的话题");
  expect(output).toContain('"finish_reason":"stop"');
});

it.each([true, false])("活动事实提示取决于本次助手是否开放查询工具 %s", async (allowed) => {
  currentModule.mockResolvedValue("people");
  const assistant = {
    enabled: true,
    ref: "preset:people",
    event_id: null,
    name: "找人",
    instructions: "",
    skill: null,
    customized: false,
    tools: allowed ? ["match.event_info"] : [],
  };
  const app = await appFor({ resolve: async () => ({ assistant }), call: vi.fn() });
  const output = await submit(app, "这场活动什么时候开始？");
  expect(calledWith().model).toBe(allowed ? "schedule" : "introductions");
  expect(calledWith().messages[0]?.role).toBe(allowed ? "system" : "assistant");
  expect(output).not.toContain("我们继续聊刚才的话题");
});

it("上游中断仍然保存已显示的片段，告知重试并释放委派和锁", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  send.mockResolvedValueOnce(
    new Response('data: {"choices":[{"delta":{"content":"部分内容"}}]}\n'),
  );
  const output = await submit(await appFor(), "继续");
  expect(finish).toHaveBeenCalledWith(
    expect.objectContaining({ content: "部分内容", status: "failed" }),
  );
  expect(output).toMatch(
    /event: run.error[\s\S]+event: message.done[\s\S]+"finish_reason":"error"/,
  );
  expect([...records.keys()]).toEqual([`jiaoji:agent:${conversationId}:seq`]);
});

it("写入失败也会告知重试并解锁", async () => {
  finish.mockRejectedValueOnce(new Error("模拟记录失败"));
  const output = await submit(await appFor(), "继续");
  expect(output).toContain("本轮对话未完成，请重试");
  expect(records.has(turnLock(conversationId))).toBe(false);
});

it("游标不合法、他人的对话、已有一轮执行时都不调用上游", async () => {
  const app = await appFor();
  expect(await submit(app, "继续", "-1")).toBe("bad_request");
  owner.mockResolvedValueOnce(randomUUID());
  expect(await submit(app, "继续")).toBe("not_found");
  records.set(turnLock(conversationId), "active");
  expect(await submit(app, "继续")).toBe("conflict");
  expect(records.get(turnLock(conversationId))).toBe("active");
  expect(send).not.toHaveBeenCalled();
});

it("读不到最新游标时撤销刚拿到的锁", async () => {
  read.mockRejectedValueOnce(new Error("游标不可用"));
  expect(await submit(await appFor(), "继续")).toBe("游标不可用");
  expect(records.has(turnLock(conversationId))).toBe(false);
  expect(send).not.toHaveBeenCalled();
});
