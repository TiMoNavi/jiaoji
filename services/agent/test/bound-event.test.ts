import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, it, expect, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { hostRole, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { ASSISTANT_INTERNAL, TOOL_INTERNAL, ToolOwner } from "@jiaoji/schema";
import { createGateway } from "../src/gateway";
import type { Redis } from "../src/replay";
import { createAgentStore } from "../src/store";
import { boundWorkshop, memoryRedis } from "./bound-event-fixture";

vi.mock("redis", () => ({ createClient: () => memoryRedis() }));
let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  for (const statement of roleStatements) await storage.pg.exec(statement);
  await storage.pg.exec(`SET ROLE ${hostRole("agent")}`);
  db = storage.db as unknown as Db;
}, 90000);
afterEach(() => {
  vi.unstubAllGlobals();
});
afterAll(async () => storage?.pg.close());

it("助手和提供方的内部校验都保留场次，缺场次的访谈仍兼容，错误编号不能静默丢掉", () => {
  const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
  const eventId = randomUUID();
  const call = {
    ref: "preset:people",
    event_id: eventId,
    owner: { ...owner, eventId },
    name: "match_find",
    namespace: "match",
    input: {},
  };
  expect(ToolOwner.parse(owner)).toEqual(owner);
  expect(ASSISTANT_INTERNAL.call.input.parse(call).owner).toEqual(call.owner);
  expect(TOOL_INTERNAL.call.input.parse(call).owner).toEqual(call.owner);
  expect(ToolOwner.safeParse({ ...owner, eventId: "缺失场次" }).success).toBe(false);
});

it.each([
  ["people", "match.find", { query: "找纸桥伙伴" }],
  ["activity", "match.event_info", {}],
] as const)(
  "对话经本地助手授权后通过 MCP 调用 %s 使用核准活动，不受另一默认活动影响",
  async (module, tool, input) => {
    const { ask, room } = await boundWorkshop(db);
    const { body, id } = await ask(module, tool, input);
    // 找人工具在样例里返回空名单，显示真实结果，不照搬模型的调用回执。
    const reply = module === "people" ? "这次没有找到合适的人选" : "已调用";
    expect(body).toContain(reply);
    expect(body).toContain('"ok":true');
    const owner = { userId: room.user, conversationId: id, turn: 1, eventId: room.active };
    expect(room.gateway).toEqual([owner]);
    expect(room.received).toEqual([owner]);
    expect(room.selected).toEqual([room.active]);
    expect(body).not.toContain(room.active);
    const repeated = await ask(undefined, tool, input, id);
    expect(repeated.body).toContain(reply);
    expect(room.received[1]).toEqual({ ...owner, turn: 3 });
    const previous = room.active;
    room.active = room.other;
    expect((await ask(module, tool, input, id)).status).toBe(403);
    expect(room.modelCalls).toBe(2);
    const next = await ask(module, tool, input);
    expect(next.body).toContain(reply);
    expect(room.selected).toEqual([previous, previous, room.active]);
    expect(room.received[2]).toMatchObject({ conversationId: next.id, eventId: room.active });
  },
  30000,
);

it("同一进程处理主办方配置，开关立即影响首页与对话，保留身份、来源和内部调用权限", async () => {
  const { app, room, origin, ask } = await boundWorkshop(db);
  const path = "/api/assistants/events/" + room.active;
  const headers = { cookie: "fixture=paper", "content-type": "application/json" };
  expect((await app.request(path)).status).toBe(401);
  expect((await app.request(path, { headers })).status).toBe(403);
  room.organizer = true;
  const settings = await app.request(path, { headers });
  expect(settings.status).toBe(200);
  expect(settings.headers.get("cache-control")).toBe("private, no-store");
  const config = {
    name: "纸桥问答",
    instructions: "",
    capabilities: [],
    enabled: false,
    version: 0,
  };
  const save = (source: string) =>
    app.request(path + "/people", {
      method: "PUT",
      headers: { ...headers, origin: source },
      body: JSON.stringify(config),
    });
  expect((await save("https://outsider.example.invalid")).status).toBe(403);
  const home = (token = "api." + room.apiSecret) =>
    app.request("/internal/assistant/matchEnabled", {
      method: "POST",
      headers: { authorization: "Bearer " + token },
      body: JSON.stringify({ user_id: room.user, event_id: room.active, selected_event: true }),
    });
  expect((await home(room.token)).status).toBe(401);
  expect(await (await home()).json()).toEqual({ enabled: true });
  expect((await save(origin)).status).toBe(200);
  expect(await (await home()).json()).toEqual({ enabled: false });
  expect((await ask("people", "match.find", { query: "帮我找搭档" })).status).toBe(403);
  expect(room.modelCalls).toBe(0);
  expect(room.received).toHaveLength(0);
});

it("无法同步本场权限时不切换到共用助手，也不请求模型", async () => {
  const { ask, room } = await boundWorkshop(db, false);
  const reply = await ask("activity", "match.event_info", {});
  expect(reply.body).toContain("run.error");
  expect(room.modelCalls).toBe(0);
  expect(room.received).toEqual([]);
});

it("组内授权、会话写入和原话查询不通过网络开放", async () => {
  const { app, room } = await boundWorkshop(db);
  const headers = { authorization: "Bearer api." + room.apiSecret };
  const request = (method: string, body = {}) =>
    app.request("/internal/" + method, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  for (const method of [
    "assistant/call",
    "assistant/resolve",
    "agent/create",
    "agent/userTexts",
    "agent/bindEvent",
    "agent/latestUserAt",
    "agent/eventId",
  ]) {
    expect((await request(method)).status).toBe(404);
  }
  const id = randomUUID();
  await createAgentStore(db).create(id, room.user, "profile");
  const input = { user_id: room.user, id, module: "profile" };
  expect(await (await request("agent/find", input)).json()).toEqual({
    conversation: { id, event_id: null },
  });
  const other = { ...input, user_id: randomUUID() };
  expect(await (await request("agent/find", other)).json()).toEqual({ conversation: null });
  await expect(storage.pg.query("select * from identity.users")).rejects.toThrow(
    /permission denied/,
  );
});

it("头像确认在对话进程读取本人照片，账号注销后不再预览", async () => {
  const { ask, room } = await boundWorkshop(db);
  const id = randomUUID();
  const { body } = await ask("profile", "material.request_avatar", { id });
  expect(body).toContain("ui.confirm_avatar");
  expect(body).not.toContain("no-image-in-chat");
  expect(room.previews).toEqual([{ user_id: room.user, id }]);
  room.deleting = true;
  const denied = await ask("profile", "material.request_avatar", { id });
  expect(denied.body).not.toContain("ui.confirm_avatar");
  expect(denied.body).toContain('"ok":false');
  expect(room.previews).toHaveLength(1);
  expect(room.received).toHaveLength(0);
});

it.each(["event_id", "eventId", "owner"])("工具参数中的 %s 不能另选活动", async (key) => {
  const { room, ask } = await boundWorkshop(db);
  const value = key === "owner" ? { eventId: room.other } : room.other;
  const result = await ask("people", "match.find", { query: "帮我找搭档", [key]: value });
  expect(result.body).toContain("这次没能核对本场人选");
  expect(result.body).toContain('"ok":false');
  expect(result.body).not.toContain("已调用");
  expect(room.gateway).toHaveLength(0);
  expect(room.received).toHaveLength(0);
});

it("普通画像访谈只交本人和对话，不附带任何一场活动", async () => {
  const { ask, room } = await boundWorkshop(db);
  const { id, body } = await ask("profile", "profile.get_context", {});
  expect(body).toContain("已调用");
  expect(room.gateway).toHaveLength(0);
  expect(room.received).toEqual([
    {
      userId: room.user,
      conversationId: id,
      turn: 1,
      conversation: {
        module: "profile",
        eventId: null,
        admissionId: null,
        userTexts: [],
        userTextCount: 0,
        latestUserAt: null,
      },
    },
  ]);
});

it("带活动的访谈工具从本人会话取场次，重入后不能续聊或复用本轮委派", async () => {
  const { ask, room } = await boundWorkshop(db);
  const id = randomUUID();
  const tool = "profile.get_context";
  const initial = await ask("profile", tool, {}, id, room.active);
  expect(initial.body).toContain("已调用");
  expect(initial.body).not.toContain(room.admission);
  const original = await createAgentStore(db).find(room.user, id, "profile");
  expect(original?.eventId).toBe(room.active);
  expect(room.received).toEqual([
    {
      userId: room.user,
      conversationId: id,
      turn: 1,
      conversation: {
        module: "profile",
        eventId: room.active,
        admissionId: room.admission,
        userTexts: [],
        userTextCount: 0,
        latestUserAt: null,
      },
    },
  ]);
  expect((await ask("profile", tool, {}, id, room.other)).status).toBe(403);
  const resumed = await ask(undefined, tool, {}, id);
  expect(resumed.body).toContain("已调用");
  room.admission = randomUUID();
  expect((await ask(undefined, tool, {}, id)).status).toBe(403);
  expect(room.modelCalls).toBe(2);
  expect(room.received).toHaveLength(2);
});

it("访谈开启后在工具读取前失去原入场资格，工具取不到本人资料", async () => {
  const { ask, room } = await boundWorkshop(db);
  room.beforeTool = () => {
    room.admission = randomUUID();
  };
  const { body } = await ask("profile", "profile.get_context", {}, randomUUID(), room.active);
  expect(room.modelCalls).toBe(1);
  expect(room.received).toHaveLength(0);
  expect(body).not.toContain("已调用");
  expect(body).toContain("run.error");
});

function invalidDelegations() {
  const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
  const assistant = { event_id: randomUUID(), ref: "preset:people", purpose: "activity" };
  return [
    ["无助手的孤立场次", JSON.stringify({ ...owner, eventId: assistant.event_id })],
    [
      "缓存夹带访谈原话",
      JSON.stringify({
        ...owner,
        conversation: {
          module: "profile",
          eventId: null,
          admissionId: null,
          userTexts: ["伪造原话"],
          userTextCount: 1,
          latestUserAt: null,
        },
      }),
    ],
    ["与助手冲突的场次", JSON.stringify({ ...owner, assistant, eventId: randomUUID() })],
    ["活动助手没有场次", JSON.stringify({ ...owner, assistant: { ...assistant, event_id: null } })],
    [
      "助手场次不是有效编号",
      JSON.stringify({ ...owner, assistant: { ...assistant, event_id: "无效" } }),
    ],
    [
      "选场却无版本",
      JSON.stringify({ ...owner, assistant: { ...assistant, selected_event: true } }),
    ],
    [
      "助手委派夹带访谈资格",
      JSON.stringify({ ...owner, assistant, interviewAdmission: randomUUID() }),
    ],
    ["不完整的委派", "{"],
  ] as const;
}

it.each(invalidDelegations())("%s 不展示工具，也不执行工具", async (_example, stored) => {
  const key = randomUUID();
  const redis = { get: async () => stored, eval: async () => 1 } as unknown as Redis;
  const audit = vi.fn();
  const store = { audit } as unknown as ReturnType<typeof createAgentStore>;
  const gateway = createGateway(redis, store, key);
  const runId = randomUUID();
  const post = async (method: string, params = {}) => {
    const response = await gateway.request("/test", {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "x-run-id": runId,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return response.json() as Promise<{ result?: unknown }>;
  };
  expect((await post("tools/list")).result).toEqual({ tools: [] });
  expect((await post("tools/call", { name: "echo", arguments: {} })).result).toMatchObject({
    isError: true,
    content: [{ type: "text", text: "本轮委派无效或已过期" }],
  });
  expect(audit).not.toHaveBeenCalled();
});
