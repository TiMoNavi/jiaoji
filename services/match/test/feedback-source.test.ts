import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { MatchError } from "../src/service";
import { sessionKey } from "../src/service/sessions";
import { checked, encode } from "../src/session-store/state";
import { guarded, query } from "./fixtures/authorized-dialogue";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

async function firstRun() {
  const demo = guarded(db);
  const { find, journal, s, owner, match, sessions } = demo;
  const result = await find();
  const first = result.people[0]!.recommendation_id!;
  const key = sessionKey(owner);
  const read = (id: string) => journal.read(s.actor, s.eventId, id);
  const send = (kind: string, ids?: string[]) =>
    match.feedback(owner, { run_id: result.run_id, kind, ids });
  const saved = () => sessions.get(key);
  return { ...demo, first, key, result, read, send, saved };
}

it("后续浏览同一人，旧批次的反馈只落在当时的卡，跳过仅影响原方向", async () => {
  const { first, browse, send, read, journal, s, key, saved, sessions } = await firstRun();
  const next = (await browse()).people[0]!.recommendation_id!;
  const restored = checked(JSON.parse(encode(s.actor, await saved()).data));
  await sessions.set(key, restored);
  expect(first).not.toBe(next);
  await send("wrong_direction");
  const original = (await read(first))!;
  const later = (await read(next))!;
  expect(original.reaction).toBe("skip");
  expect(later.reaction).toBeNull();
  const excluded = (direction: string) => journal.excluded(s.actor, s.eventId, direction);
  expect((await excluded(original.directionKey)).has(s.target)).toBe(true);
  expect((await excluded(later.directionKey)).has(s.target)).toBe(false);
  expect((await saved()).hints).toHaveLength(1);
});

it("同方向找两次同一人，按 run_id 分别记录反应，已认识不被旧页面覆盖", async () => {
  const { first, find, send, match, owner, read, s } = await firstRun();
  const second = await find();
  const next = second.people[0]!.recommendation_id!;
  expect(next).not.toBe(first);
  await send("interested", [s.target, s.target]);
  expect((await read(first))?.reaction).toBe("interested");
  expect((await read(next))?.reaction).toBeNull();
  await match.feedback(owner, { run_id: second.run_id, kind: "known" });
  await match.feedback(owner, { run_id: second.run_id, kind: "swap" });
  expect((await read(next))?.reaction).toBe("known");
  expect((await read(first))?.reaction).toBe("interested");
});

it("老会话只有唯一对应才补记，无法判定时不污染后来的浏览卡或偏好", async () => {
  const { first, browse, sessions, saved, send, read, key } = await firstRun();
  async function legacy() {
    const state = await saved();
    delete state.runs[0]!.people[0]!.recommendation_id;
    await sessions.set(key, state);
  }
  await legacy();
  await send("interested");
  expect((await read(first))?.reaction).toBe("interested");
  const next = (await browse()).people[0]!.recommendation_id!;
  await legacy();
  await expect(send("wrong_direction")).rejects.toBeInstanceOf(MatchError);
  expect((await read(first))?.reaction).toBe("interested");
  expect((await read(next))?.reaction).toBeNull();
  expect((await saved()).skipped).toEqual([]);
  expect((await saved()).hints).toEqual([]);
});

it("同人其他会话和浏览的真实编号也不能替换原批次的编号", async () => {
  const { first, match, owner, browse, send, read, sessions, saved, key } = await firstRun();
  const other = await match.find({ ...owner, conversationId: randomUUID() }, { query });
  const otherKey = other.people[0]!.recommendation_id!;
  const next = (await browse()).people[0]!.recommendation_id!;
  for (const wrong of [otherKey, next, randomUUID()]) {
    const state = await saved();
    state.runs[0]!.people[0]!.recommendation_id = wrong;
    if (wrong !== next) state.recommendationIntents![wrong] = query;
    await sessions.set(key, state);
    await expect(send("known")).rejects.toBeInstanceOf(MatchError);
  }
  for (const id of [first, otherKey, next]) expect((await read(id))?.reaction).toBeNull();
  expect((await saved()).known).toEqual([]);
});

it("同向两轮的编号互相串用时，拒绝有歧义的反馈", async () => {
  const { first, find, sessions, saved, send, key, read } = await firstRun();
  const next = (await find()).people[0]!.recommendation_id!;
  const state = await saved();
  state.runs[1]!.people[0]!.recommendation_id = next;
  await sessions.set(key, state);
  await expect(send("known")).rejects.toBeInstanceOf(MatchError);
  expect((await read(first))?.reaction).toBeNull();
  expect((await read(next))?.reaction).toBeNull();
});

it("非这轮候选、失效轮次、退出后重入或下架都不能留下反应", async () => {
  const { first, match, owner, send, s, read, saved } = await firstRun();
  await expect(send("interested", [s.target, randomUUID()])).rejects.toBeInstanceOf(MatchError);
  await expect(
    match.feedback(owner, { run_id: randomUUID(), kind: "interested" }),
  ).rejects.toBeInstanceOf(MatchError);
  const people = s.people;
  s.people = [s.me];
  await expect(send("interested")).rejects.toBeInstanceOf(MatchError);
  s.people = people;
  s.members[1]!.admission_id = randomUUID();
  await expect(send("interested")).rejects.toBeInstanceOf(MatchError);
  expect((await read(first))?.reaction).toBeNull();
  expect((await saved()).interested).toEqual([]);
});
