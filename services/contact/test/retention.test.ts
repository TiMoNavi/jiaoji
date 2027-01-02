import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactGrants, introductionTotals } from "../src/db";
import { createContactSweep } from "../src/main";
import { eraseContacts } from "../src/public";
import { expireIntroductions } from "../src/retention";
import { campus, note } from "./fixtures/campus";
import { cutoff, paperBridge, revokedExamples, priorSchema } from "./fixtures/retention";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const missing = { found: false, accepted: false, recommendation_id: null };

it("满 30 天前最后一毫秒仍可见，恰好到期收件箱只保留独立授权", async () => {
  const { time, alice, bob, charlie, inbox, grant_id, recommendation_id } = await paperBridge(db);
  time.setTime(cutoff - 1);
  expect(JSON.stringify(await inbox(alice))).toContain(recommendation_id);
  expect(JSON.stringify(await inbox(bob))).toContain(note);
  expect(JSON.stringify(await inbox(charlie))).toContain(note);
  time.setTime(cutoff);
  expect(await inbox(alice)).toMatchObject({
    incoming: [],
    outgoing: [],
    contacts: [{ grant_id, channels: [{ value: "builder@example.test" }] }],
  });
  expect(await inbox(bob)).toMatchObject({ incoming: [], outgoing: [], contacts: [{ grant_id }] });
  expect(await inbox(charlie)).toEqual({
    pending_limit: 20,
    incoming: [],
    outgoing: [],
    contacts: [],
  });
});

it("清理未执行时，旧通知、介绍来源、反馈资格和二次回应也准时失效", async () => {
  const room = await paperBridge(db);
  const { api, time, alice, bob, event, grant_id, ignored, accepted, notice, decide } = room;
  const input = { event_id: event, user_id: alice, grant_id };
  const declined = () => api.introductionSource({ ...input, grant_id: ignored });
  time.setTime(cutoff - 1);
  expect(await accepted()).toEqual({
    found: true,
    accepted: true,
    recommendation_id: room.recommendation_id,
  });
  expect(await declined()).toMatchObject({ found: true, accepted: false });
  expect(await notice()).toEqual({ available: true });
  time.setTime(cutoff);
  expect(await accepted()).toEqual(missing);
  expect(await declined()).toEqual(missing);
  expect(await api.meetingSource(input)).toEqual({ accepted: false, recommendation_id: null });
  expect(await notice()).toEqual({ available: false });
  expect((await decide(grant_id, bob)).status).toBe(404);
});

it("复核名册期间撤回授权时，介绍来源不能返回旧推荐号", async () => {
  const { services, grant_id, accepted } = await paperBridge(db);
  const roster = services.signups.roster;
  services.signups.roster = async (input) => {
    await db
      .update(contactGrants)
      .set({ revokedAt: new Date() })
      .where(eq(contactGrants.id, grant_id));
    return roster(input);
  };
  expect(await accepted()).toEqual(missing);
});

it("已过期的名单即便无法再读，仍可打开双方同意的联系方式", async () => {
  const { time, inbox, alice, services, calls } = await paperBridge(db);
  const before = calls.roster;
  time.setTime(cutoff);
  services.signups.roster = async () => {
    throw Error("旧场名单已清理");
  };
  expect(await inbox(alice)).toMatchObject({
    outgoing: [],
    contacts: [{ channels: [{ value: "builder@example.test" }] }],
  });
  expect(calls.roster).toBe(before);
});

it("先注销或重复注销不让已匿名的历史计数减少，未涉及的介绍仍可读", async () => {
  const { alice, bob, stats, grants, inbox, accepted } = await paperBridge(db);
  expect(await stats()).toEqual({ sent: 2, accepted: 1 });
  await db.transaction((tx) => eraseContacts(tx, bob));
  await eraseContacts(db, bob);
  expect(await accepted()).toEqual(missing);
  expect(await grants()).toHaveLength(1);
  expect(await inbox(alice)).toMatchObject({ outgoing: [{ status: "pending" }], contacts: [] });
  expect(await stats()).toEqual({ sent: 2, accepted: 1 });
  await eraseContacts(db, alice);
  expect(await grants()).toEqual([]);
  expect(await stats()).toEqual({ sent: 2, accepted: 1 });
});

it("同一场并发清理只计一次，待处理、忽略和已撤销不再保留，已同意双方脱离本场", async () => {
  const room = await paperBridge(db);
  const { time, grant_id, runtime, alice, bob, event, grants, stats } = room;
  await revokedExamples(db, room);
  const before = await stats();
  expect(before).toEqual({ sent: 5, accepted: 2 });
  time.setTime(cutoff - 1);
  expect(await expireIntroductions(runtime)).toBe(0);
  expect(await grants()).toHaveLength(5);
  time.setTime(cutoff);
  const runs = await Promise.all([expireIntroductions(runtime), expireIntroductions(runtime)]);
  expect(runs.sort()).toEqual([0, 5]);
  expect(await grants()).toEqual([]);
  expect(await stats()).toEqual(before);
  expect(
    await db.select().from(introductionTotals).where(eq(introductionTotals.eventId, event)),
  ).toEqual([{ eventId: event, ...before }]);
  const saved = await db.select().from(contactGrants).where(eq(contactGrants.requesterId, alice));
  expect(saved).toMatchObject([
    {
      id: grant_id,
      requesterId: alice,
      targetId: bob,
      status: "accepted",
      via: "request",
      eventId: null,
      requestId: null,
      message: null,
      supplemented: false,
      recommendationId: null,
      requesterAdmissionId: null,
      targetAdmissionId: null,
    },
  ]);
  expect(await db.select().from(contactGrants).where(eq(contactGrants.requesterId, bob))).toEqual(
    [],
  );
});

it("旧授权保持双向唯一，新场可重新介绍过期的其他人，注销仍能撤掉独立渠道", async () => {
  const room = await paperBridge(db);
  const { alice, bob, charlie, grant_id, api } = room;
  const next = room.host([alice, bob, charlie]);
  const pending = await room.submit(bob, charlie);
  room.time.setTime(cutoff);
  await expireIntroductions(room.runtime);
  expect(await room.notice()).toEqual({ available: false });
  expect(await room.accepted()).toEqual(missing);
  expect((await room.decide(grant_id, bob)).status).toBe(404);
  expect((await room.decide(pending, charlie)).status).toBe(404);
  expect(await room.inbox(alice)).toMatchObject({
    contacts: [{ grant_id, channels: [{ value: "builder@example.test" }] }],
    outgoing: [],
  });
  for (const [from, to] of [
    [alice, bob],
    [bob, alice],
  ] as const) {
    const response = await room.send(from, to, next);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: grant_id, status: "accepted", already_sent: true });
  }
  expect((await room.send(charlie, bob, next)).status).toBe(201);
  expect(await api.introductions({ event_id: next })).toEqual({ sent: 1, accepted: 0 });
  await eraseContacts(db, alice);
  expect(await api.connected({ a: alice, b: bob })).toEqual({ connected: false });
  expect(await room.stats()).toEqual({ sent: 3, accepted: 1 });
  expect(await api.pending({ event_id: next, user_id: bob })).toEqual({ count: 1 });
});

it("结束时间冲突、未知、改期、草稿与核对中断都不误删，恢复后能重跑", async () => {
  const { time, runtime, event, published, grants } = await paperBridge(db);
  time.setTime(cutoff);
  const gate = published.get(event)!;
  const events = runtime.events;
  const gates = events.gates;
  const sweep = () => expireIntroductions(runtime);
  const endedAt = gate.ends_at;
  for (const ends_at of [null, "时间不明", new Date(cutoff).toISOString()]) {
    gate.ends_at = ends_at;
    expect(await sweep()).toBe(0);
  }
  gate.ends_at = endedAt;
  gate.status = "draft";
  expect(await sweep()).toBe(0);
  gate.status = "published";
  events.gates = async () => ({ events: [] });
  expect(await sweep()).toBe(0);
  events.gates = async () => ({ events: [gate, { ...gate, ends_at: null }] });
  expect(await sweep()).toBe(0);
  let calls = 0;
  events.gates = async () => ({
    events: [++calls === 1 ? gate : { ...gate, ends_at: new Date(0).toISOString() }],
  });
  expect(await sweep()).toBe(0);
  events.gates = async () => {
    if (++calls > 3) throw Error("复核暂不可用");
    return { events: [gate] };
  };
  await expect(sweep()).rejects.toThrow();
  expect(await grants()).toHaveLength(2);
  events.gates = gates;
  expect(await sweep()).toBe(2);
  expect(await sweep()).toBe(0);
});

it("匿名计数写入失败时，同一批介绍不会只清掉一半，重试不多算", async () => {
  const { time, runtime, event, grants, stats } = await paperBridge(db);
  time.setTime(cutoff);
  await db.insert(introductionTotals).values({ eventId: event, sent: 2_147_483_647, accepted: 0 });
  await expect(expireIntroductions(runtime)).rejects.toThrow();
  expect(await grants()).toHaveLength(2);
  await db.delete(introductionTotals).where(eq(introductionTotals.eventId, event));
  expect(await expireIntroductions(runtime)).toBe(2);
  expect(await stats()).toEqual({ sent: 2, accepted: 1 });
});

it("同一场的注销和到期交错时匿名计数完整，二维码授权不算介绍且不受别人注销影响", async () => {
  const { time, runtime, event, stats, api, alice, bob, charlie } = await paperBridge(db);
  const other = randomUUID();
  await db.insert(contactGrants).values({
    requesterId: other,
    targetId: charlie,
    eventId: event,
    via: "qr_mutual",
    status: "accepted",
  });
  time.setTime(cutoff);
  await Promise.all([
    eraseContacts(db, alice),
    expireIntroductions(runtime),
    eraseContacts(db, bob),
  ]);
  expect(await api.connected({ a: alice, b: bob })).toEqual({ connected: false });
  expect(await api.connected({ a: other, b: charlie })).toEqual({ connected: true });
  expect(await stats()).toEqual({ sent: 2, accepted: 1 });
  expect(await expireIntroductions(runtime)).toBe(0);
});

it("百场以上只向活动服务分批核对场次，永不把别场数据一起清空", async () => {
  const { host, published, services, event, api } = campus(db);
  const ids = Array.from({ length: 101 }, () => host([]));
  for (const id of ids) published.get(id)!.ends_at = new Date(0).toISOString();
  await db.insert(contactGrants).values(
    [...ids, event].flatMap((eventId) =>
      ["ignored", "revoked"].map((status) => ({
        eventId,
        requesterId: randomUUID(),
        targetId: randomUUID(),
        via: "request",
        status,
      })),
    ),
  );
  const calls: string[][] = [];
  const events = {
    async gates(input: { event_ids?: string[] }) {
      calls.push(input.event_ids ?? []);
      return services.events.gates(input);
    },
  };
  expect(await expireIntroductions({ db, events, clock: () => new Date(cutoff) })).toBe(202);
  expect(calls.every((page) => page.length <= 100 && new Set(page).size === page.length)).toBe(
    true,
  );
  expect(calls.length).toBeLessThanOrEqual(4);
  for (const id of ids) expect(calls.filter((page) => page.includes(id))).toHaveLength(2);
  expect(await api.introductions({ event_id: event })).toEqual({ sent: 2, accepted: 0 });
  expect(
    await db.select().from(contactGrants).where(eq(contactGrants.eventId, event)),
  ).toHaveLength(2);
});

it("超过一千笔时中断复核，已提交的一批与未处理明细仍保持同一口径", async () => {
  const { event, services, published, api } = campus(db);
  published.get(event)!.ends_at = new Date(0).toISOString();
  const records = Array.from({ length: 1_001 }, (_, index) => ({
    eventId: event,
    requesterId: randomUUID(),
    targetId: randomUUID(),
    via: "request",
    status: index % 2 === 0 ? "accepted" : "ignored",
  }));
  await db.insert(contactGrants).values(records);
  let calls = 0;
  const events = {
    async gates(input: { event_ids?: string[] }) {
      if (++calls === 3) throw Error("第二批复核中断");
      return services.events.gates(input);
    },
  };
  const sweep = () => expireIntroductions({ db, events, clock: () => new Date(cutoff) });
  await expect(sweep()).rejects.toThrow("第二批复核中断");
  const remaining = () => db.select().from(contactGrants).where(eq(contactGrants.eventId, event));
  expect(await remaining()).toHaveLength(1);
  expect(await api.introductions({ event_id: event })).toEqual({ sent: 1_001, accepted: 501 });
  expect(await sweep()).toBe(1);
  expect(await remaining()).toEqual([]);
  expect(await api.introductions({ event_id: event })).toEqual({ sent: 1_001, accepted: 501 });
});

it("后台任务只查活动的内部接口并以最新时间为准", async () => {
  const { event, services, published, grants, stats } = await paperBridge(db);
  const origin = "https://paper-bridge.test";
  let calls = 0;
  const sweep = createContactSweep({
    db,
    origin,
    token: randomUUID(),
    contactKey: randomUUID(),
    identityUrl: origin,
    signupUrl: origin,
    eventUrl: origin,
    matchUrl: origin,
    async fetch(url, init) {
      expect(String(url)).toBe(origin + "/internal/event/gates");
      expect(init?.signal).toBeTruthy();
      const input = JSON.parse(String(init?.body));
      expect(Object.keys(input)).toEqual(["event_ids"]);
      calls++;
      return Response.json(await services.events.gates(input));
    },
  });
  published.get(event)!.ends_at = null;
  expect(await sweep()).toBe(0);
  published.get(event)!.ends_at = new Date(Date.now() - 31 * 24 * 60 * 60 * 1_000).toISOString();
  expect(await sweep()).toBe(2);
  expect(calls).toBe(3);
  expect(await stats()).toEqual({ sent: 2, accepted: 1 });
  expect(await grants()).toEqual([]);
});

it("已有介绍的旧库升级只建汇总和索引，保留双方授权、留言与反向唯一约束", async () => {
  const { pg } = memory;
  await priorSchema(pg);
  const alice = randomUUID(),
    bob = randomUUID(),
    event = randomUUID();
  const insert = `INSERT INTO contact_previous.contact_grants
    (requester_id,target_id,event_id,message,status,via)
    VALUES ($1,$2,$3,$4,$5,'request')`;
  await pg.query(insert, [alice, bob, event, note, "accepted"]);
  await pg.query(insert, [alice, randomUUID(), event, note, "pending"]);
  const rows = async () =>
    (await pg.query("SELECT * FROM contact_previous.contact_grants ORDER BY id")).rows;
  const before = await rows();
  const migration = new URL("../migrations/0002_introduction_retention.sql", import.meta.url);
  const sql = await readFile(migration, "utf8");
  await pg.exec(sql.replaceAll('"contact"', '"contact_previous"'));
  expect(await rows()).toEqual(before);
  await expect(pg.query(insert, [bob, alice, event, note, "pending"])).rejects.toThrow();
  const totals = await pg.query("SELECT * FROM contact_previous.introduction_totals");
  expect(totals.rows).toEqual([]);
});
