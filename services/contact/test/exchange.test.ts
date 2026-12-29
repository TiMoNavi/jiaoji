import { randomUUID } from "node:crypto";
import { type Db, outbox } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog, contactChannels, contactGrants } from "../src/db";
import { eraseContacts } from "../src/public";
import { contactCallers } from "../src/main";
import { campus, note } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("两场都在时必须选活动，唯一共同活动的老入口可沿用，不能借别场入场", async () => {
  const { send, alice, bob, charlie, host, event } = campus(db);
  const second = host([alice, bob]);
  expect((await send(alice, bob)).status).toBe(422);
  expect((await send(alice, charlie, second)).status).toBe(403);
  expect((await send(alice, alice.toUpperCase(), event)).status).toBe(400);
  expect((await send(alice, charlie)).status).toBe(201);
  expect((await send(alice, bob, second)).status).toBe(201);
  const rows = await db.select().from(contactGrants).where(eq(contactGrants.requesterId, alice));
  expect(rows.map((row) => row.eventId).sort()).toEqual([event, second].sort());
});

function recordProof(
  proofs: ReturnType<typeof campus>["proofs"],
  event: string,
  alice: string,
  bob: string,
) {
  const recommendation_id = randomUUID();
  proofs.set(recommendation_id, {
    recommendation_id,
    event_id: event,
    user_id: alice,
    target_id: bob,
  });
  return recommendation_id;
}

it("来自推荐的请求必须同时属于本人、对方和本场，仅发起者可查来源", async () => {
  const { proofs, alice, bob, charlie, send, submit, event, host, api, inbox } = campus(db);
  const second = host([alice, bob]);
  const recommendation_id = recordProof(proofs, event, alice, bob);
  expect((await send(alice, bob, undefined, { recommendation_id })).status).toBe(422);
  for (const attempt of [
    send(alice, bob, second, { recommendation_id }),
    send(alice, charlie, event, { recommendation_id }),
    send(charlie, bob, event, { recommendation_id }),
  ]) {
    expect((await attempt).status).toBe(403);
  }
  const grant_id = await submit(alice, bob, event, { recommendation_id });
  const input = { grant_id, event_id: event, user_id: alice };
  expect(await api.introductionSource(input)).toEqual({
    found: true,
    accepted: false,
    recommendation_id,
  });
  for (const query of [
    { ...input, event_id: second },
    { ...input, user_id: bob },
    { ...input, user_id: charlie },
  ]) {
    expect(await api.introductionSource(query)).toEqual({
      found: false,
      accepted: false,
      recommendation_id: null,
    });
  }
  expect(JSON.stringify(await inbox(bob))).not.toContain(recommendation_id);
  expect(JSON.stringify(await inbox(alice))).toContain(recommendation_id);
  const [eventNotice] = await db.select().from(outbox).where(eq(outbox.key, event));
  expect(JSON.stringify(eventNotice)).not.toContain(recommendation_id);
});

it("跳过后重试或换请求编号都沿用待处理回执，先撤回才能发新申请", async () => {
  const { submit, event, send, alice, bob, decide, api, call } = campus(db);
  const request_id = randomUUID();
  const first = await submit(alice, bob, event, { request_id });
  await decide(first, bob, "ignored");
  const replay = await send(alice, bob, event, { request_id });
  expect(replay.status).toBe(200);
  const original = { id: first, already_sent: true, status: "pending" };
  expect(await replay.json()).toEqual(original);
  const again = await send(alice, bob, event, { request_id: randomUUID() });
  expect(await again.json()).toEqual(original);
  expect((await call(alice, "requests/" + first, "PATCH", { action: "withdraw" })).ok).toBe(true);
  const second = await submit(alice, bob, event, { request_id: randomUUID() });
  expect(second).not.toBe(first);
  expect(
    await api.introductionSource({ event_id: event, user_id: alice, grant_id: second }),
  ).toEqual({ found: true, accepted: false, recommendation_id: null });
});

it("原活动结束后不能继续同意或新发，另场可重新发起，独立联系不算别场新增", async () => {
  const { event, alice, bob, charlie, host, published, submit, send, decide, api } = campus(db);
  const second = host([alice, bob]);
  const previous = await submit();
  published.get(event)!.ends_at = new Date().toISOString();
  expect((await send(alice, charlie, event)).status).toBe(409);
  expect((await decide(previous, bob)).status).toBe(409);
  const next = await submit(alice, bob, second);
  expect((await decide(next, bob)).status).toBe(200);
  const third = host([alice, bob]);
  const reverse = await send(bob, alice, third);
  expect(await reverse.json()).toMatchObject({ status: "accepted", already_sent: true });
  expect(await api.introductions({ event_id: third })).toEqual({ sent: 0, accepted: 0 });
});

it.each(["alice", "bob"] as const)(
  "一方重新入场时旧申请、通知和积压都失效，允许重发 %s",
  async (key) => {
    const group = campus(db);
    const { event, alice, bob, arrive, submit, send, decide, inbox, api } = group;
    const original = await submit();
    const [row] = await db.select().from(contactGrants).where(eq(contactGrants.id, original));
    const user = group[key];
    arrive(event, user);
    expect((await decide(original, bob)).ok).toBe(false);
    expect(JSON.stringify(await inbox(alice))).not.toContain(note);
    expect(JSON.stringify(await inbox(bob))).not.toContain(note);
    const target = {
      event_id: event,
      target_id: original,
      user_id: bob,
      version: row!.createdAt.getTime(),
      kind: "introduction" as const,
    };
    expect(await api.notificationTarget(target)).toEqual({ available: false });
    expect(await api.pendingIntroductions({ user_ids: [bob] })).toEqual({
      items: [{ user_id: bob, count: 0, with_message: 0, without_message: 0 }],
    });
    const renewed = await send(alice, bob, event);
    expect(renewed.status).toBe(201);
    expect(await renewed.json()).not.toMatchObject({ id: original });
  },
);

it("仅双方同意后开放仍有效的交换渠道，退出不再给活动内容，撤销后独立渠道也收起", async () => {
  const { event, alice, bob, book, rooms, inbox, submit, decide, api } = campus(db);
  const channel = await book.add(bob, {
    kind: "email",
    label: "纸桥",
    value: "model@example.test",
    audience: "connected",
  });
  await book.add(bob, {
    kind: "email",
    label: "私人",
    value: "secret@example.test",
    audience: "owner",
  });
  const id = await submit();
  expect(await book.visibleTo(alice, bob, true)).toEqual([]);
  await decide(id, bob);
  rooms.get(event)!.delete(alice);
  const view = await inbox(alice);
  expect(JSON.stringify(view)).not.toContain(note);
  expect(view).toMatchObject({
    contacts: [{ grant_id: id, channels: [{ value: "model@example.test" }] }],
  });
  expect(JSON.stringify(view)).not.toContain("secret@example");
  await db
    .update(contactChannels)
    .set({ expiresAt: new Date(0) })
    .where(eq(contactChannels.id, channel));
  expect(await book.visibleTo(alice, bob, true)).toEqual([]);
  expect(await inbox(alice)).toMatchObject({ contacts: [{ channels: [] }] });
  await db.update(contactGrants).set({ revokedAt: new Date() }).where(eq(contactGrants.id, id));
  expect(await api.connected({ a: alice, b: bob })).toEqual({ connected: false });
  expect(await inbox(alice)).toMatchObject({ contacts: [] });
  await eraseContacts(db, alice);
  expect(
    await db.select().from(contactAccessLog).where(eq(contactAccessLog.viewerId, alice)),
  ).toEqual([]);
});

it("成员消失、场次关闭、批准和忽略会立即更新实际积压，服务异常拒绝冒充零", async () => {
  const { event, bob, submit, decide, api, services, arrive, host, published, people } = campus(db);
  const other = host([bob]);
  const count = async () => (await api.pendingIntroductions({ user_ids: [bob] })).items[0]!.count;
  const requests = [];
  for (let i = 0; i < 6; i++) {
    const sender = randomUUID();
    const room = i === 5 ? other : event;
    arrive(room, sender);
    requests.push({ sender, id: await submit(sender, bob, room) });
    expect(await count()).toBe(i + 1);
  }
  await decide(requests[0]!.id, bob);
  expect(await count()).toBe(5);
  await decide(requests[1]!.id, bob, "ignored");
  expect(await count()).toBe(4);
  people.delete(requests[2]!.sender);
  published.get(other)!.ends_at = new Date(0).toISOString();
  expect(await count()).toBe(2);
  services.signups.roster = async () => {
    throw new Error("名册服务暂不可用");
  };
  await expect(count()).rejects.toThrow();
});
it("300 名参加者各收到五份介绍时，按场次批量核验，不逐人取资料", async () => {
  const { host, rooms, api, traffic, calls } = campus(db);
  const ids = Array.from({ length: 300 }, () => randomUUID());
  const eventId = host(ids);
  const seats = rooms.get(eventId)!;
  const requests = ids.flatMap((targetId, index) =>
    Array.from({ length: 5 }, (_, step) => {
      const requesterId = ids[(index + step + 1) % ids.length]!;
      return {
        requesterId,
        targetId,
        eventId,
        via: "request",
        status: "pending",
        requesterAdmissionId: seats.get(requesterId)!.admission_id,
        targetAdmissionId: seats.get(targetId)!.admission_id,
      };
    }),
  );
  for (let offset = 0; offset < requests.length; offset += 250) {
    await db.insert(contactGrants).values(requests.slice(offset, offset + 250));
  }
  const started = performance.now();
  const counts = await api.pendingIntroductions({ user_ids: ids });
  const elapsed = Math.round(performance.now() - started);
  expect(counts.items).toEqual(
    ids.map((user_id) => ({ user_id, count: 5, with_message: 0, without_message: 5 })),
  );
  expect(calls).toEqual({ roster: 1, membership: 0, memberships: 0 });
  expect(traffic).toEqual({ cards: 1, gates: 1, recommendations: 0 });
  process.stdout.write(
    `批量计数 300 人、1500 份介绍，内存库查询与模拟权限核验共 ${elapsed} 毫秒\n`,
  );
}, 30000);

it("旧请求不推断推荐来源，名册无法证明连续在场时不能恢复旧介绍", async () => {
  const { event, alice, bob, rooms, api, decide } = campus(db);
  const [legacy] = await db
    .insert(contactGrants)
    .values({
      requesterId: alice,
      targetId: bob,
      eventId: event,
      via: "request",
      status: "pending",
    })
    .returning();
  const input = { grant_id: legacy!.id, event_id: event, user_id: alice };
  expect(await api.introductionSource(input)).toEqual({
    found: true,
    accepted: false,
    recommendation_id: null,
  });
  expect(await api.pendingIntroductions({ user_ids: [bob] })).toEqual({
    items: [{ user_id: bob, count: 1, with_message: 0, without_message: 1 }],
  });
  rooms.get(event)!.get(alice)!.joined_at = null;
  expect(await api.introductionSource(input)).toMatchObject({ found: false });
  expect((await decide(legacy!.id, bob)).status).toBe(404);
  expect(await api.pendingIntroductions({ user_ids: [bob] })).toEqual({
    items: [{ user_id: bob, count: 0, with_message: 0, without_message: 0 }],
  });
});

it("推荐、通知只读各自核验接口，不能读渠道或代改资料", () => {
  const services = { api: "a", profile: "b", match: "c", notify: "d" };
  for (const method of [
    "visibleTo",
    "list",
    "add",
    "update",
    "remove",
    "qrStatus",
    "saveQr",
    "removeQr",
    "introductions",
  ]) {
    expect(Object.keys(contactCallers(method, services))).toEqual(["api"]);
  }
  expect(Object.keys(contactCallers("connected", services))).toEqual(["api", "profile"]);
  expect(Object.keys(contactCallers("notificationTarget", services))).toEqual(["notify"]);
  for (const method of ["pendingIntroductions", "introductionSource"]) {
    expect(Object.keys(contactCallers(method, services))).toEqual(["match"]);
  }
});

it("没有本次入场编号或入场时间不合法时，不能建立无人可处理的新申请", async () => {
  const { alice, bob, event, rooms, send } = campus(db);
  const seat = rooms.get(event)!.get(bob)!;
  const admission = seat.admission_id;
  seat.admission_id = "";
  expect((await send(alice, bob, event)).status).toBe(409);
  seat.admission_id = admission;
  seat.joined_at = "无法核验";
  expect((await send(alice, bob, event)).status).toBe(409);
  const rows = await db.select().from(contactGrants).where(eq(contactGrants.eventId, event));
  expect(rows).toEqual([]);
});

it("有旧请求时重放相同操作编号不能换人、换场或复活已经失效的授权", async () => {
  const { alice, bob, charlie, event, host, submit, send, arrive } = campus(db);
  const request_id = randomUUID();
  const second = host([alice, bob]);
  await submit(alice, bob, event, { request_id });
  expect((await send(alice, charlie, event, { request_id })).status).toBe(409);
  expect((await send(alice, bob, second, { request_id })).status).toBe(409);
  arrive(event, bob);
  expect((await send(alice, bob, event, { request_id })).status).toBe(409);
});
