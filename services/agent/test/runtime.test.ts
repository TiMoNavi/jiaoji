import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResolvedAssistant } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import type { AssistantApi } from "../src/gateway";
import { createAgentRuntime } from "../src/index";
import { turnLock } from "../src/replay";
import { applyTurn } from "./retention-turn";

const conversationId = randomUUID();
const userId = randomUUID();
const path = `/conversations/${conversationId}`;
const owner = vi.fn(async () => userId);
const begin = vi.fn(async () => ({ seq: 5, context: [{ role: "assistant", content: "上文" }] }));
const finish = vi.fn(async () => undefined);
const currentModule = vi.fn(async () => "profile");
const matches = vi.fn(async () => true);
const peopleHistory = vi.fn(async () => ({ expected_ids: [], require_history: false }));
const store = {
  create: vi.fn(),
  owner,
  module: currentModule,
  assistantScope: vi.fn(async () => null),
  profileScope: vi.fn(async () => ({ eventId: null, admissionId: null })),
  begin,
  finish,
  matches,
  peopleHistory,
};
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
    if (keys.length < 4) return applyTurn(records, keys, args);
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
  matches.mockResolvedValue(true);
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
    { sessionVisible: async () => ({ visible: true }) },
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
  const service = workshop();
  service.assistant.tools = allowed ? ["match.event_info"] : [];
  const app = await appFor(service);
  const output = await submit(app, "这场活动什么时候开始？");
  expect(calledWith().model).toBe(allowed ? "schedule" : "introductions");
  expect(calledWith().messages[0]?.role).toBe("system");
  expect(
    calledWith().messages.some((message) => message.content.includes("match_event_info_mcp")),
  ).toBe(allowed);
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

function workshop() {
  const assistant: ResolvedAssistant = {
    ref: "preset:people",
    event_id: randomUUID(),
    enabled: true,
    reviewable: true,
    revision: "1:schedule:people.find",
    name: "纸桥工坊",
    instructions: "",
    skill: null,
    customized: false,
    tools: ["match.find", "ui.ask_choice"],
  };
  const resolve = vi.fn(async () => ({ assistant }));
  return { assistant, resolve, call: vi.fn() };
}

function ask(app: Hono, module: string, event_id?: string) {
  return app.request(path + "/turns", {
    method: "POST",
    body: JSON.stringify({ module, event_id, text: "今天有什么环节？" }),
  });
}

it.each(["people", "activity"])("关闭助手后 %s 新旧会话与历史回放均不放行", async (module) => {
  const service = workshop();
  service.assistant.enabled = false;
  service.assistant.reviewable = false;
  currentModule.mockResolvedValue(module);
  const app = await appFor(service);
  expect(await (await ask(app, module)).text()).toBe("forbidden");
  expect(await submit(app, "旧对话继续")).toBe("forbidden");
  expect(await (await app.request(path + "/stream")).text()).toBe("forbidden");
  expect(send).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
});

it("活动问答仍使用管理者的功能开关并单独绑定活动和授权", async () => {
  const service = workshop();
  service.assistant.purpose = "activity";
  service.assistant.tools = ["activity.schedule"];
  currentModule.mockResolvedValue("activity");
  const app = await appFor(service);
  expect(await (await ask(app, "activity")).text()).toContain("message.done");
  expect(service.resolve).toHaveBeenCalledWith({
    user_id: userId,
    preset: "people",
    purpose: "activity",
  });
  const link = { eventId: service.assistant.event_id, revision: service.assistant.revision };
  expect(store.create).toHaveBeenCalledWith(conversationId, userId, "activity", link);
  expect(matches).toHaveBeenCalledWith(conversationId, userId, "activity", link);
  expect(calledWith().messages[0]?.content).toContain("不能找人");
  expect(send).toHaveBeenCalledTimes(1);
});

it("本场与助手授权不再对应旧对话时，不能再用旧上下文、缓存和切换入口来找人", async () => {
  currentModule.mockResolvedValue("people");
  matches.mockResolvedValue(false);
  const app = await appFor(workshop());
  expect(await submit(app, "找会搭桥的人")).toBe("forbidden");
  expect(await (await ask(app, "activity")).text()).toBe("forbidden");
  expect(await (await app.request(path + "/stream")).text()).toBe("forbidden");
  expect(send).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
});

it("活动结束后只可回顾仍有资格的本场记录，移出后不再读取", async () => {
  const service = workshop();
  currentModule.mockResolvedValue("people");
  streamed("纸桥工坊的虚构历史");
  const app = await appFor(service);
  const live = await submit(app, "请推荐一位交流设计的同伴");
  expect(live).toContain("纸桥工坊");
  service.assistant.enabled = false;
  expect(await submit(app, "再介绍一位")).toBe("forbidden");
  expect(await (await app.request(path + "/stream")).text()).toBe(live);
  service.assistant.reviewable = false;
  expect(await (await app.request(path + "/stream")).text()).toBe("forbidden");
  expect(send).toHaveBeenCalledTimes(1);
});

it("画像和办活动对话不受找人权限影响", async () => {
  const service = workshop();
  service.assistant.enabled = false;
  currentModule.mockResolvedValue("event");
  const app = await appFor(service);
  expect(await (await ask(app, "event")).text()).toContain("message.done");
  expect(service.resolve).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledTimes(1);
});

it("复核前被移出时不向模型交付上下文，断开回放也不会补发缓存", async () => {
  const service = workshop();
  currentModule.mockResolvedValue("people");
  const app = await appFor(service);
  const initial = { ...service.assistant };
  service.resolve.mockResolvedValueOnce({ assistant: initial });
  service.assistant.enabled = false;
  service.assistant.reviewable = false;
  const response = await submit(app, "询问本场日程");
  expect(response).not.toContain("纸桥工坊");
  expect(send).not.toHaveBeenCalled();
  expect(await (await app.request(path + "/stream")).text()).toBe("forbidden");
});

it("接收消息期间被撤销权限，剩余正文不交付", async () => {
  const service = workshop();
  currentModule.mockResolvedValue("people");
  const app = await appFor(service);
  send.mockImplementationOnce(async () => {
    service.assistant.enabled = false;
    service.assistant.reviewable = false;
    return new Response(
      'data: {"choices":[{"delta":{"content":"虚构的活动内资料"}}]}\n' +
        'data: {"choices":[{"finish_reason":"stop"}]}\n',
    );
  });
  const reply = await submit(app, "有谁在工坊做志愿者？");
  expect(reply).not.toContain("虚构的活动内资料");
  expect(reply).toContain("run.error");
  expect(await (await app.request(path + "/stream")).text()).toBe("forbidden");
});

it("不能通过把已存在的找人对话改报成办活动来访问历史", async () => {
  const service = workshop();
  const app = await appFor(service);
  currentModule.mockResolvedValue("people");
  expect(await (await ask(app, "event")).text()).toBe("forbidden");
  expect(send).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
});

it("未接入助手服务、旧版缺少授权记录时，找人不能直接调用模型", async () => {
  currentModule.mockResolvedValue("people");
  const disconnected = await appFor();
  expect(await submit(disconnected, "找人")).toBe("unavailable");
  expect(await (await disconnected.request(path + "/stream")).text()).toBe("unavailable");
  const older = workshop();
  delete older.assistant.revision;
  const app = await appFor(older);
  expect(await submit(app, "继续")).toBe("forbidden");
  expect(await (await app.request(path + "/stream")).text()).toBe("forbidden");
  expect(send).not.toHaveBeenCalled();
});

it.each(["activity", "people"] as const)(
  "首轮带对本场编号的 %s 仍按服务器的当前资格和配置发起",
  async (purpose) => {
    const service = workshop();
    service.assistant.purpose = purpose;
    service.assistant.selected_event = true;
    if (purpose === "activity") service.assistant.tools = ["activity.schedule"];
    currentModule.mockResolvedValue(purpose);
    const app = await appFor(service);
    const response = await ask(app, purpose, service.assistant.event_id!);
    expect(service.resolve).toHaveBeenCalledWith({
      user_id: userId,
      preset: "people",
      purpose,
      event_id: service.assistant.event_id,
    });
    expect(await response.text()).toContain("message.done");
    expect(send).toHaveBeenCalledTimes(1);
  },
);

it("画像访谈超时保留本人输入，提示手填或重试，不输出上游正文，重试能继续", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  send.mockRejectedValueOnce(new DOMException("不应写入日志的虚构摘录", "TimeoutError"));
  const app = await appFor();
  const text = "我在纸舟社负责图例";
  const failed = await submit(app, text);
  expect(begin).toHaveBeenCalledWith(expect.objectContaining({ content: text }));
  expect(failed).toContain("run.error");
  expect(failed).toMatch(/重试.*手[动填]/);
  expect(failed).not.toContain("不应写入日志");
  expect(JSON.stringify(warn.mock.calls)).not.toContain("不应写入日志");
  expect(finish).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  expect(records.has(turnLock(conversationId))).toBe(false);
  streamed("我们来聊合作方式");
  const continued = await submit(app, text, String(events.length));
  expect(continued).toContain("我们来聊合作方式");
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "completed" }));
});
