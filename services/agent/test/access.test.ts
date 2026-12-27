import { randomUUID } from "node:crypto";
import { createApp } from "@jiaoji/server";
import type { ResolvedAssistant } from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { conversationRoutes } from "../src/conversations";
import type { TurnRuntime } from "../src/turn";

const person = { id: randomUUID(), name: "虚构的工坊向导" };
const messageId = randomUUID();
const oldText = "曾在纸桥工坊做展示";
function replay() {
  const card = { directive_id: randomUUID(), tool: "ui.show_people", args: { people: [person] } };
  const records = [
    { type: "ui.directive", data: card },
    { type: "message.delta", data: { message_id: messageId, delta: oldText } },
  ];
  const xRange = vi.fn(async (_key: string, start: string) =>
    records
      .map((event, index) => ({ id: `${index + 1}-0`, message: { event: JSON.stringify(event) } }))
      .slice(Number(start.slice(1).split("-")[0])),
  );
  return { xRange, exists: async () => false, set: vi.fn(async () => null) };
}

function credentials(purpose: "people" | "activity") {
  const userId = randomUUID(),
    id = randomUUID(),
    eventId = randomUUID();
  const assistant: ResolvedAssistant = {
    ref: "preset:people",
    event_id: eventId,
    purpose,
    enabled: true,
    reviewable: true,
    revision: "1:找人",
    name: "虚构旧标题",
    instructions: "仅限本场",
    skill: null,
    customized: false,
    tools: purpose === "people" ? ["match.find"] : ["activity.schedule"],
  };
  const authenticate = vi.fn(async (): Promise<string | null> => userId);
  const assistants = { resolve: vi.fn(async () => ({ assistant })), call: vi.fn() };
  const matches = { sessionVisible: vi.fn(async () => ({ visible: true })) };
  const history = { expected_ids: [person.id as string], require_history: true };
  const store = {
    create: vi.fn(),
    owner: vi.fn(async () => userId),
    module: vi.fn(async (): Promise<string> => purpose),
    matches: vi.fn(async () => true),
    assistantScope: vi.fn(async () => null),
    profileScope: vi.fn(async () => null),
    peopleHistory: vi.fn(async () => history),
    begin: vi.fn(),
  };
  return { userId, id, eventId, authenticate, assistant, assistants, matches, store, history };
}

function fixture(purpose: "people" | "activity" = "people", disconnected = false) {
  const context = credentials(purpose);
  const { authenticate, assistants, store, matches, id } = context;
  const runtime = { redis: replay(), store, callAgent: vi.fn(), agentOf: vi.fn() };
  const routes = conversationRoutes(
    runtime as unknown as TurnRuntime,
    authenticate,
    assistants,
    disconnected ? undefined : matches,
  );
  const { app } = createApp([routes]);
  const path = `/api/conversations/${id}/`;
  const get = (action: string, after = "0") =>
    app.request(path + action, { headers: { "Last-Event-ID": after } });
  const send = (module?: string, event_id?: string) =>
    app.request(path + "turns", {
      method: "POST",
      body: JSON.stringify({ text: "继续刚才的话题", module, event_id }),
      headers: { "Last-Event-ID": "1" },
    });
  return { ...context, ...runtime, get, send };
}

async function denied(response: Response, status: number) {
  const content = await response.text();
  expect(content).not.toContain(oldText);
  expect(content).not.toContain(person.name);
  expect(content).not.toContain("虚构旧标题");
  expect(content).not.toContain(person.id);
  expect(response.status).toBe(status);
}

it("只返回本人、本场和入口。回看前核验全部旧候选，历史正文和卡片不缓存", async () => {
  const { get, userId, eventId, id, matches } = fixture();
  const access = await get("access");
  expect(access.status).toBe(200);
  expect(access.headers.get("Cache-Control")).toContain("no-store");
  expect(await access.json()).toEqual({
    user_id: userId,
    event_id: eventId,
    module: "people",
    reviewable: true,
  });
  expect(matches.sessionVisible).toHaveBeenCalledWith({
    user_id: userId,
    event_id: eventId,
    session_id: id,
    expected_ids: [person.id],
    require_history: true,
  });
  const output = await get("stream");
  expect(output.headers.get("Cache-Control")).toContain("no-store");
  const text = await output.text();
  expect(text).toContain(oldText);
  expect(text).toContain(person.name);
});

it("本人未发布、撤回或离场时不能加载、回放或把原话送给模型", async () => {
  const { get, send, assistant, matches, store, callAgent, redis } = fixture();
  assistant.enabled = false;
  assistant.reviewable = false;
  await denied(await get("access"), 403);
  await denied(await get("stream"), 403);
  await denied(await send(), 403);
  expect(matches.sessionVisible).not.toHaveBeenCalled();
  expect(store.begin).not.toHaveBeenCalled();
  expect(callAgent).not.toHaveBeenCalled();
  expect(redis.xRange).not.toHaveBeenCalled();
});

it("已换号、退出登录或不是活动助手的会话，访问检查不透露会话信息", async () => {
  const { get, authenticate, store, assistants } = fixture();
  authenticate.mockResolvedValueOnce(randomUUID());
  await denied(await get("access"), 404);
  authenticate.mockResolvedValueOnce(null);
  await denied(await get("access"), 401);
  store.module.mockResolvedValueOnce("profile");
  await denied(await get("access"), 404);
  expect(assistants.resolve).not.toHaveBeenCalled();
});

it("候选或时段失效时，即使游标跳过了卡片也不返回后文，不调用模型", async () => {
  const { get, send, matches, callAgent, redis } = fixture();
  matches.sessionVisible.mockResolvedValue({ visible: false });
  await denied(await get("access"), 403);
  await denied(await get("stream", "1"), 403);
  await denied(await send("people"), 403);
  await denied(await send(), 403);
  expect(redis.set).not.toHaveBeenCalled();
  expect(redis.xRange).not.toHaveBeenCalled();
  expect(callAgent).not.toHaveBeenCalled();
});

it("旧记录有无效人物编号时整段不可见，不能删掉该编号后复看其他文字", async () => {
  const { get, history, matches } = fixture();
  history.expected_ids.push("旧编号");
  await denied(await get("access"), 403);
  await denied(await get("stream"), 403);
  expect(matches.sessionVisible).not.toHaveBeenCalled();
});

it("人员复验服务缺失或暂不可用时不给缓存、正文或上游错误内容", async () => {
  await denied(await fixture("people", true).get("access"), 503);
  const { get, send, matches, callAgent } = fixture();
  matches.sessionVisible.mockRejectedValue(new Error(person.name));
  await denied(await get("access"), 503);
  await denied(await get("stream"), 503);
  await denied(await send(), 503);
  expect(callAgent).not.toHaveBeenCalled();
});

it("普通活动问答不用人员复验，缓存到期返回空流", async () => {
  const { get, userId, eventId, redis, store, matches } = fixture("activity");
  expect(await (await get("access")).json()).toEqual({
    user_id: userId,
    event_id: eventId,
    module: "activity",
    reviewable: true,
  });
  redis.xRange.mockResolvedValue([]);
  const stream = await get("stream");
  expect(stream.status).toBe(200);
  expect(await stream.text()).toBe("");
  expect(store.peopleHistory).not.toHaveBeenCalled();
  expect(matches.sessionVisible).not.toHaveBeenCalled();
});

it.each(["account", "match"])(
  "从缓存取到消息期间权限变化（%s），不发出任何人物和旧对话",
  async (change) => {
    const { get, matches, authenticate, userId } = fixture();
    if (change === "match")
      matches.sessionVisible
        .mockResolvedValueOnce({ visible: true })
        .mockResolvedValue({ visible: false });
    else authenticate.mockResolvedValueOnce(userId).mockResolvedValue(randomUUID());
    const body = await (await get("stream")).text();
    expect(body).toContain("run.error");
    expect(body).not.toContain(oldText);
    expect(body).not.toContain(person.name);
  },
);

it("权限查询结束前换号时，不返回之前的用户与活动编号", async () => {
  const { get, authenticate, userId, eventId } = fixture();
  authenticate.mockResolvedValueOnce(userId).mockResolvedValue(randomUUID());
  const response = await get("access");
  const body = await response.text();
  expect(body).not.toContain(userId);
  expect(body).not.toContain(eventId);
  expect(response.status).toBe(403);
});

it.each(["people", "activity"] as const)(
  "缓存里出现超出 %s 权限的人物卡，整段内容不可交付",
  async (module) => {
    const { get, history } = fixture(module);
    history.expected_ids = [];
    history.require_history = false;
    const result = await (await get("stream")).text();
    expect(result).toContain("run.error");
    expect(result).not.toContain(oldText);
    expect(result).not.toContain(person.name);
  },
);

it("上游拒绝原因带历史标题或人名时，页面只收到安全提示", async () => {
  const { assistant, get } = fixture();
  assistant.reviewable = false;
  assistant.denied = assistant.name + person.name;
  await denied(await get("access"), 403);
  await denied(await get("stream"), 403);
});

it("旧缓存人物编号格式已失效，整批作废，仅提示重新打开对话", async () => {
  const { get, redis } = fixture();
  const records = await redis.xRange("unused", "(0-0");
  const first = records[0]!;
  first.message.event = first.message.event.replace(person.id, "过期编号");
  redis.xRange.mockResolvedValue(records);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const body = await (await get("stream")).text();
    expect(body).toContain("run.error");
    expect(body).not.toContain(oldText);
    expect(body).not.toContain(person.name);
    expect(body).not.toContain("过期编号");
    expect(error).not.toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
});

it.each(["people", "activity"] as const)(
  "发送 %s 前已切换活动，页面带来的旧场次不能绑定或继续",
  async (module) => {
    const { send, store, callAgent, redis } = fixture(module);
    await denied(await send(module, randomUUID()), 403);
    await denied(await send(module, "无效场次"), 422);
    expect(store.create).not.toHaveBeenCalled();
    await denied(await send(undefined, randomUUID()), 403);
    expect(redis.set).not.toHaveBeenCalled();
    expect(callAgent).not.toHaveBeenCalled();
  },
);
