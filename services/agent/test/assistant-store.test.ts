import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { conversations } from "../src/db";
import { createAgentStore } from "../src/store";
import { createConversations } from "../src/public";
import { preparePeopleTool } from "../src/people-tools";
import { reviewSession, submitSession } from "../src/session";
import type { AssistantApi } from "../src/gateway";
import type { MatchReview } from "../src/people-check";

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db as unknown as Db;
}, 90000);

afterAll(async () => testDb?.pg.close());

it("同一编号只能认第一场、第一种入口和当时的助手权限，删除后不再访问", async () => {
  const userId = randomUUID();
  const id = randomUUID();
  const store = createAgentStore(db);
  const link = { eventId: randomUUID(), revision: "1:schedule:people.find" };
  await store.create(id, userId, "people", link);
  const matches = (value = link) => store.matches(id, userId, "people", value);
  expect(await matches()).toBe(true);
  const next = { ...link, eventId: randomUUID() };
  await store.create(id, userId, "people", next);
  expect(await matches(next)).toBe(false);
  expect(await matches({ ...link, revision: "2" })).toBe(false);
  expect(await store.matches(id, userId, "activity", link)).toBe(false);
  expect(await store.matches(id, randomUUID(), "people", link)).toBe(false);
  expect(await matches()).toBe(true);
  expect(await store.remove(id, userId)).toBe(true);
  expect(await matches()).toBe(false);
});

it("旧对话缺少授权记录，或活动已删除，都不能改绑到新活动", async () => {
  const userId = randomUUID();
  const id = randomUUID();
  const store = createAgentStore(db);
  const link = { eventId: randomUUID(), revision: "1:schedule:activity.schedule" };
  await store.create(id, userId, "people");
  await store.create(id, userId, "people", link);
  expect(await store.matches(id, userId, "people", link)).toBe(false);
  const ordinary = randomUUID();
  await store.create(ordinary, userId, "activity", link);
  expect(await store.matches(ordinary, userId, "activity", link)).toBe(true);
  await createConversations(db).unbindEvent(link.eventId);
  expect(await store.matches(ordinary, userId, "activity", link)).toBe(false);
});

it("候选编号去重保留，不记正文。临近的两次调用不互相覆盖，换场、换号或已删除不能写入", async () => {
  const store = createAgentStore(db);
  const id = randomUUID(),
    userId = randomUUID(),
    eventId = randomUUID();
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()] as const;
  await store.create(id, userId, "people", { eventId, revision: "1" });
  const history = () => store.peopleHistory(id, userId, eventId);
  expect(await history()).toEqual({ require_history: false, expected_ids: [] });
  await Promise.all([
    store.rememberPeople(id, userId, eventId, [a, b]),
    store.rememberPeople(id, userId, eventId, [b, c]),
  ]);
  const saved = await history();
  expect(saved?.require_history).toBe(true);
  expect(saved?.expected_ids.sort()).toEqual([a, b, c].sort());
  expect(await store.matches(id, userId, "people", { eventId, revision: "1" })).toBe(true);
  await expect(store.rememberPeople(id, randomUUID(), eventId, [a])).rejects.toThrow();
  await expect(store.rememberPeople(id, userId, randomUUID(), [a])).rejects.toThrow();
  await expect(store.rememberPeople(id, userId, eventId, ["无效编号"])).rejects.toThrow();
  expect(await history()).toEqual(expect.objectContaining({ require_history: true }));
  await store.remove(id, userId);
  expect(await history()).toBeUndefined();
  await expect(store.rememberPeople(id, userId, eventId, [a])).rejects.toThrow();
});

it("缺失复验记录的旧对话不可补写成新的空白会话", async () => {
  const store = createAgentStore(db);
  const id = randomUUID(),
    userId = randomUUID(),
    eventId = randomUUID();
  await store.create(id, userId, "people", { eventId, revision: "1" });
  await db
    .update(conversations)
    .set({ state: { assistantRevision: "1" }, title: "旧工坊向导" })
    .where(eq(conversations.id, id));
  expect(await store.peopleHistory(id, userId, eventId)).toBeUndefined();
  await expect(store.rememberPeople(id, userId, eventId, [])).rejects.toThrow();
});

function activeAssistant(event_id: string): AssistantApi {
  const assistant = {
    ref: "preset:people",
    purpose: "people" as const,
    event_id,
    enabled: true,
    reviewable: true,
    revision: "1:people.find",
    customized: false,
    name: "纸桥工坊",
    instructions: "",
    skill: null,
    tools: ["match.find"],
  };
  return {
    resolve: async () => ({ assistant }),
    call: async () => {
      throw new Error("复核时不可调用工具");
    },
  };
}

function paperSession() {
  const store = createAgentStore(db);
  const id = randomUUID(),
    userId = randomUUID(),
    eventId = randomUUID();
  const person = { id: randomUUID(), name: "虚构的纸桥组成员" };
  let expired = false;
  const matches: MatchReview = {
    sessionVisible: async ({ require_history, expected_ids }) => ({
      visible: !require_history || (!expired && expected_ids.includes(person.id)),
    }),
  };
  const session = {
    id,
    userId,
    store,
    matches,
    assistants: activeAssistant(eventId),
    account: async () => userId,
  };
  return {
    session,
    person,
    eventId,
    expire: () => {
      expired = true;
    },
  };
}

it("首次找人、工具交付和下次重开共用同一条证据，缓存过期不能重置授权", async () => {
  const { session, person, eventId, expire } = paperSession();
  const { id, userId } = session;
  const started = await submitSession(session, "people");
  const check = await preparePeopleTool(session, eventId, "match.find", { query: "纸桥结构" });
  const batch = { run_id: randomUUID(), people: [person] };
  await check({
    output: { value: batch },
    directives: [{ tool: "ui.show_people", args: batch }],
  });
  const [row] = await db
    .select({ state: conversations.state })
    .from(conversations)
    .where(eq(conversations.id, id));
  expect(row?.state).toEqual({
    assistantRevision: "1:people.find",
    review: { expected_ids: [person.id], require_history: true },
  });
  expect(await (await reviewSession(session))?.access()).toEqual({
    user_id: userId,
    event_id: eventId,
    module: "people",
    reviewable: true,
  });
  expire();
  const refused = { code: "forbidden" };
  await expect(started.recheck!()).rejects.toMatchObject(refused);
  await expect(reviewSession(session)).rejects.toMatchObject(refused);
  await expect(submitSession(session, "people")).rejects.toMatchObject(refused);
  await expect(submitSession(session)).rejects.toMatchObject(refused);
});

it("本场累计 300 人可复验，超限绝不舍弃较早交付的人", async () => {
  const store = createAgentStore(db);
  const id = randomUUID(),
    userId = randomUUID(),
    eventId = randomUUID();
  const ids = Array.from({ length: 300 }, () => randomUUID());
  await store.create(id, userId, "people", { eventId, revision: "1" });
  await store.rememberPeople(id, userId, eventId, ids);
  await expect(store.rememberPeople(id, userId, eventId, [randomUUID()])).rejects.toThrow();
  expect(await store.peopleHistory(id, userId, eventId)).toEqual({
    expected_ids: ids,
    require_history: true,
  });
});

it("明确指定的活动保留在会话，工具交付、无参续接和回放不读取默认场", async () => {
  const { session, eventId, person, expire } = paperSession();
  const { id, userId, store } = session;
  const original = session.assistants.resolve;
  let revision = "本次入场";
  const fields: (string | undefined)[] = [];
  session.assistants.resolve = async (input) => {
    fields.push(input.event_id);
    const { assistant } = await original(input);
    return {
      assistant: {
        ...assistant,
        event_id: input.event_id ?? randomUUID(),
        selected_event: input.event_id ? true : undefined,
        revision,
      },
    };
  };
  const first = await submitSession({ ...session, expectedEventId: eventId }, "people");
  expect(first.assistant?.event_id).toBe(eventId);
  await store.rememberPeople(id, userId, eventId, [person.id]);
  await first.recheck!();
  const follow = await submitSession(session);
  expect(follow.assistant?.event_id).toBe(eventId);
  expect((await (await reviewSession(session))?.access())?.event_id).toBe(eventId);
  const denied = { code: "forbidden" };
  await expect(
    submitSession({ ...session, expectedEventId: randomUUID() }, "people"),
  ).rejects.toMatchObject(denied);
  expect(new Set(fields)).toEqual(new Set([eventId]));
  revision = "重新入场";
  await expect(first.recheck!()).rejects.toMatchObject(denied);
  await expect(reviewSession(session)).rejects.toMatchObject(denied);
  revision = "本次入场";
  expire();
  await expect(reviewSession(session)).rejects.toMatchObject(denied);
});
