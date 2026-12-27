import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, it, expect, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ASSISTANT_INTERNAL, TOOL_INTERNAL, ToolOwner } from "@jiaoji/schema";
import { createGateway } from "../src/gateway";
import type { Redis } from "../src/replay";
import type { createAgentStore } from "../src/store";
import { boundWorkshop, memoryRedis } from "./bound-event-fixture";

vi.mock("redis", () => ({ createClient: () => memoryRedis() }));
let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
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
  "正式代理和 MCP 两跳转发 %s 时使用核准活动，不受另一默认活动影响",
  async (module, tool, input) => {
    const { ask, room } = await boundWorkshop(db);
    const { body, id } = await ask(module, tool, input);
    expect(body).toContain("已调用");
    const owner = { userId: room.user, conversationId: id, turn: 1, eventId: room.active };
    expect(room.gateway).toEqual([owner]);
    expect(room.received).toEqual([owner]);
    expect(room.selected).toEqual([room.active]);
    expect(body).not.toContain(room.active);
    const repeated = await ask(undefined, tool, input, id);
    expect(repeated.body).toContain("已调用");
    expect(room.received[1]).toEqual({ ...owner, turn: 3 });
    const previous = room.active;
    room.active = room.other;
    expect((await ask(module, tool, input, id)).status).toBe(403);
    expect(room.modelCalls).toBe(2);
    const next = await ask(module, tool, input);
    expect(next.body).toContain("已调用");
    expect(room.selected).toEqual([previous, previous, room.active]);
    expect(room.received[2]).toMatchObject({ conversationId: next.id, eventId: room.active });
  },
  30000,
);

it.each(["event_id", "eventId", "owner"])("工具参数中的 %s 不能另选活动", async (key) => {
  const { room, ask } = await boundWorkshop(db);
  const value = key === "owner" ? { eventId: room.other } : room.other;
  const result = await ask("people", "match.find", { query: "帮我找搭档", [key]: value });
  expect(result.body).toContain("已拒绝");
  expect(room.gateway).toHaveLength(0);
  expect(room.received).toHaveLength(0);
});

it("普通画像访谈只交本人和对话，不附带任何一场活动", async () => {
  const { ask, room } = await boundWorkshop(db);
  const { id, body } = await ask("profile", "profile.get_context", {});
  expect(body).toContain("已调用");
  expect(room.gateway).toHaveLength(0);
  expect(room.received).toEqual([{ userId: room.user, conversationId: id, turn: 1 }]);
});

function invalidDelegations() {
  const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
  const assistant = { event_id: randomUUID(), ref: "preset:people", purpose: "activity" };
  return [
    ["无助手的孤立场次", JSON.stringify({ ...owner, eventId: assistant.event_id })],
    ["与助手冲突的场次", JSON.stringify({ ...owner, assistant, eventId: randomUUID() })],
    ["活动助手没有场次", JSON.stringify({ ...owner, assistant: { ...assistant, event_id: null } })],
    [
      "助手场次不是有效编号",
      JSON.stringify({ ...owner, assistant: { ...assistant, event_id: "无效" } }),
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
