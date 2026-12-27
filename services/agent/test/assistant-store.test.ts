import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createAgentStore } from "../src/store";
import { createConversations } from "../src/public";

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
