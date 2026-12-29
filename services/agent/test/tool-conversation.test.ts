import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { hostRole, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { redactContacts } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { conversations, messages } from "../src/db";
import { activeTurn, delegate } from "../src/delegation";
import { createConversations } from "../src/public";
import { type Redis, turnLock } from "../src/replay";
import { createAgentStore } from "../src/store";
import { toolConversation } from "../src/tool-conversation";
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

const empty = { userTexts: [], userTextCount: 0, latestUserAt: null };

it("建草稿先核对真实运行记录，只有当前用户最后的消息能绑定新活动", async () => {
  const store = createAgentStore(db);
  const userId = randomUUID(),
    conversationId = randomUUID(),
    runId = randomUUID(),
    eventId = randomUUID();
  await store.create(conversationId, userId, "event");
  await store.begin({
    userId,
    conversationId,
    runId,
    messageId: randomUUID(),
    model: "fixture",
    content: "纸桥活动",
  });
  const turn = {
    runId,
    admissionId: undefined,
    current: async () => true,
    claimDraft: async () => true,
  };
  const createChatDraft = vi.fn(async () => ({ event_id: eventId }));
  const events = {
    createChatDraft,
    chatAccess: async () => ({}),
    chat: vi.fn(),
  };
  const invoke = (seq: number) =>
    toolConversation(db, events, {
      owner: { userId, conversationId, turn: seq },
      turn,
      access: { module: "event", evidence: "none" },
    });
  await expect(invoke(3)).rejects.toMatchObject({ code: "forbidden" });
  expect(createChatDraft).not.toHaveBeenCalled();
  const expected = { ...empty, module: "event", admissionId: null, eventId };
  await expect(invoke(1)).resolves.toEqual(expected);
  expect(createChatDraft).toHaveBeenCalledWith({ user_id: userId });
  expect(events.chat).not.toHaveBeenCalled();
});

it("已结束活动仍传本人原始场次和入场编号，画像写入只收到遮蔽后的本人原话，新句排前", async () => {
  const { ask, room } = await boundWorkshop(db);
  const id = randomUUID();
  room.ended = true;
  const first = "我设计过纸桥，邮箱 bridge@example.invalid";
  room.text = first;
  await ask("profile", "profile.get_context", {}, id, room.active);
  room.text = "我还测试过承重。";
  const result = await ask(undefined, "profile.propose", {}, id);
  expect(result.body).toContain("已调用");
  expect(result.body).not.toContain("bridge@example.invalid");
  expect(result.body).not.toContain(room.admission);
  const latest = await createConversations(db).latestUserAt(id);
  expect(room.received[1]).toEqual({
    userId: room.user,
    conversationId: id,
    turn: 3,
    conversation: {
      module: "profile",
      eventId: room.active,
      admissionId: room.admission,
      userTexts: [room.text, redactContacts(first).text],
      userTextCount: 2,
      latestUserAt: latest!.toISOString(),
    },
  });
  expect(JSON.stringify(room.received)).not.toContain("bridge@example.invalid");
  expect(room.gateway).toHaveLength(0);
});

it.each([
  "ui.ask",
  "ui.confirm_facts",
  "ui.show_preview",
  "ui.set_stage",
  "ui.open_contact_settings",
  "profile.get_draft",
])("%s 只交必要的访谈信息，同名工具拿不到会话", async (tool) => {
  const { ask, room } = await boundWorkshop(db);
  const { id } = await ask("profile", "profile.get_context", {});
  const response = await ask(undefined, tool, {}, id);
  expect(response.body).toContain("已调用");
  const userTextCount = ["ui.ask", "ui.confirm_facts"].includes(tool) ? 2 : 0;
  expect(room.received[1]).toEqual({
    userId: room.user,
    conversationId: id,
    turn: 3,
    conversation: { ...empty, module: "profile", eventId: null, admissionId: null, userTextCount },
  });
  expect(room.gateway).toHaveLength(0);
});

it.each(["本人已删除对话", "归属变化", "本轮已过期"])("%s 时不转交历史", async (example) => {
  const { ask, room } = await boundWorkshop(db);
  const id = randomUUID();
  room.beforeTool = async () => {
    if (example === "本人已删除对话") await createAgentStore(db).remove(id, room.user);
    else if (example === "归属变化")
      await db.update(conversations).set({ userId: randomUUID() }).where(eq(conversations.id, id));
    else
      await db
        .insert(messages)
        .values({ conversationId: id, role: "user", content: "另一轮", seq: 2 });
  };
  const result = await ask("profile", "profile.propose", {}, id);
  expect(result.body).not.toContain("已调用");
  expect(room.received).toHaveLength(0);
});

it("拒绝请求夹带本人信息或跨模块调用，不能以此建场或取得访谈资料", async () => {
  const { ask, room } = await boundWorkshop(db);
  const conversation = { ...empty, module: "profile", eventId: null, admissionId: null };
  for (const input of [{ conversation }, { owner: { conversation } }]) {
    expect((await ask("profile", "profile.propose", input)).body).not.toContain("已调用");
  }
  await ask("event", "profile.propose", {});
  await ask("profile", "event.get_draft", {});
  expect(room.received).toHaveLength(0);
  expect(room.drafts).toEqual([]);
  expect(room.accesses).toEqual([]);
});

it("工具委派不存访谈原文，回合锁或委派一旦失效就停止交付", async () => {
  const cache = memoryRedis();
  const redis = cache as unknown as Redis;
  const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
  const forged = { ...owner, conversation: { ...empty, userTexts: ["伪造原话"] } };
  const runId = randomUUID();
  expect(() => delegate(redis, runId, forged)).toThrow();
  const current = activeTurn(redis, runId, owner, JSON.stringify(owner));
  await delegate(redis, runId, owner);
  expect(await current.current()).toBe(false);
  await cache.set(turnLock(owner.conversationId), runId, {});
  expect(await current.current()).toBe(true);
  await delegate(redis, runId, { ...owner, turn: 2 });
  expect(await current.current()).toBe(false);
});

it("并行打开空草稿只创建和绑定一次，原活动失去管理权后不能重建或取走历史", async () => {
  const { ask, room } = await boundWorkshop(db);
  room.parallel = true;
  const { id, body } = await ask("event", "event.get_draft", {});
  expect(body).toContain("已调用");
  expect(room.drafts).toEqual([room.user]);
  expect(room.received).toHaveLength(2);
  expect(await createConversations(db).eventId(id)).toBe(room.active);
  const binding = { ...empty, module: "event", eventId: room.active, admissionId: null };
  for (const owner of room.received)
    expect(owner).toEqual({
      userId: room.user,
      conversationId: id,
      turn: 1,
      conversation: binding,
    });
  room.parallel = false;
  const oldEvent = room.active;
  room.active = room.other;
  const denied = await ask(undefined, "event.propose", {}, id);
  expect(denied.body).not.toContain("已调用");
  expect(room.received).toHaveLength(2);
  expect(room.accesses).toEqual([oldEvent, oldEvent, oldEvent]);
  expect(await createConversations(db).eventId(id)).toBe(oldEvent);
  expect(room.drafts).toEqual([room.user]);
  expect(room.gateway).toHaveLength(0);
});

it("活动修改只交最近一百句本人原话，重新遮蔽旧资料", async () => {
  const { ask, room } = await boundWorkshop(db);
  room.organizer = true;
  const chats = createConversations(db);
  const { id } = await chats.create(room.user, "event", room.active);
  const old = Array.from({ length: 103 }, (_, index) => ({
    conversationId: id,
    role: "user",
    content: "旧消息 " + index,
    seq: index + 1,
  }));
  old[102]!.content = "联系 old@example.invalid";
  await db.insert(messages).values(old);
  await ask("event", "event.propose", {}, id);
  const userTexts = [
    room.text,
    ...old
      .slice(-99)
      .reverse()
      .map(({ content }) => redactContacts(content).text),
  ];
  expect(room.received[0]?.conversation).toEqual({
    ...empty,
    module: "event",
    eventId: room.active,
    admissionId: null,
    userTextCount: 100,
    userTexts,
  });
  expect(JSON.stringify(room.received)).not.toContain("old@example.invalid");
  expect(room.drafts).toEqual([]);
  expect(room.gateway).toHaveLength(0);
});

it("办活动的创建、预览与确认沿用原地址，先验登录和来源，再验会话和活动管理权", async () => {
  const { app, room, origin } = await boundWorkshop(db);
  const path = "/api/events/" + room.active + "/conversation";
  const headers = { cookie: "fixture=paper", origin, "content-type": "application/json" };
  const open = { method: "POST", headers };
  expect((await app.request(path, { method: "POST", headers: { origin } })).status).toBe(401);
  expect(
    (
      await app.request(path, {
        method: "POST",
        headers: { ...headers, origin: "https://outside.invalid" },
      })
    ).status,
  ).toBe(403);
  expect(room.accesses).toEqual([]);
  expect((await app.request(path, open)).status).toBe(404);
  room.organizer = true;
  const start = await app.request(path, open);
  expect(start.status).toBe(200);
  expect(start.headers.get("cache-control")).toBe("no-store");
  const { id } = (await start.json()) as { id: string };
  const preview = "/api/events/by-conversation/" + id;
  expect((await app.request(preview)).status).toBe(401);
  expect(await (await app.request(preview, { headers })).json()).toMatchObject({ id: room.active });
  const decision = { id: randomUUID(), apply: true };
  const review = { ...open, body: JSON.stringify(decision) };
  const confirm = path + "/" + id + "/review";
  expect((await app.request(confirm, review)).status).toBe(200);
  const input = { user_id: room.user, event_id: room.active, conversation_id: id };
  expect(room.changes).toEqual([input, { ...input, decision }]);
  room.organizer = false;
  expect((await app.request(confirm, review)).status).toBe(404);
  expect((await app.request(preview, { headers })).status).toBe(404);
  expect(room.drafts).toEqual([]);
});

it("错误场次、非本人会话和非法审核内容不得转交，未绑定的预览不新建活动", async () => {
  const { app, room, origin } = await boundWorkshop(db);
  const chats = createConversations(db);
  const { id } = await chats.create(randomUUID(), "event", room.active);
  const other = await chats.create(room.user, "event", room.other);
  const emptyId = randomUUID();
  await createAgentStore(db).create(emptyId, room.user, "event");
  const headers = { cookie: "fixture=paper", origin, "content-type": "application/json" };
  for (const target of [id, emptyId]) {
    expect((await app.request("/api/events/by-conversation/" + target, { headers })).status).toBe(
      404,
    );
  }
  const review = (target: string, body: unknown) =>
    app.request("/api/events/" + room.active + "/conversation/" + target + "/review", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  const decision = { id: randomUUID(), apply: false };
  for (const target of [id, emptyId, other.id])
    expect((await review(target, decision)).status).toBe(404);
  expect((await review(id, { ...decision, apply: "true" })).status).toBe(422);
  expect((await review(id, { ...decision, conversation_id: other.id })).status).toBe(422);
  expect(room.changes).toEqual([]);
  expect(room.drafts).toEqual([]);
});
