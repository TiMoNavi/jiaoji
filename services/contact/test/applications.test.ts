import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { CONTACT_EXCHANGE, CONTACT_INTERNAL } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog, contactGrants } from "../src/db";
import { dailyRequestLimit, pendingLimit } from "../src/limits";
import { campus, note } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

it("新申请要有理由，拒绝空发不占名额，两种设置均能独立调整", async () => {
  const { event, alice, bob, charlie, inbox, send, submit } = campus(db, {
    pendingLimit: 3,
    dailyRequestLimit: 1,
  });
  for (const message of [undefined, "", "  \n　"]) {
    expect((await send(alice, bob, event, { message })).status).toBe(422);
  }
  const id = await submit();
  expect(await inbox(bob)).toMatchObject({
    pending_limit: 3,
    incoming: [{ id, message: note, supplemented: false }],
  });
  expect((await send(alice, charlie, event)).status).toBe(429);
  expect((await send(alice, bob, event)).status).toBe(200);
});

it("旧空白申请可重放、补一句、撤回，配额不可退还，换场或换人不能复用", async () => {
  const { event, alice, bob, charlie, host, inbox, call, send } = campus(db, {
    dailyRequestLimit: 1,
  });
  const request_id = randomUUID();
  const [legacy] = await db
    .insert(contactGrants)
    .values({
      eventId: event,
      requesterId: alice,
      targetId: bob,
      requestId: request_id,
      via: "request",
      status: "pending",
      initiallyBlank: true,
    })
    .returning();
  const id = legacy!.id;
  const retry = { request_id, message: "" };
  expect(await (await send(alice, bob, event, retry)).json()).toEqual({
    id,
    status: "pending",
    already_sent: true,
  });
  expect((await send(alice, charlie, event, retry)).status).toBe(409);
  expect((await send(alice, bob, host([alice, bob]), retry)).status).toBe(409);
  const patch = (body: object) => call(alice, "requests/" + id, "PATCH", body);
  expect((await patch({ action: "append", message: note })).ok).toBe(true);
  expect(await inbox(bob)).toMatchObject({ incoming: [{ id, message: note, supplemented: true }] });
  expect((await patch({ action: "append", message: note })).status).toBe(409);
  expect((await patch({ action: "withdraw" })).ok).toBe(true);
  expect((await send(alice, bob, event, retry)).status).toBe(409);
  expect((await send(alice, bob, event)).status).toBe(429);
});

it("刷卡仅取本次入场有效的好友编号，不解密渠道，不能跨场恢复", async () => {
  const { event, alice, bob, host, book, submit, call, decide, arrive } = campus(db);
  await book.add(bob, {
    kind: "email",
    label: "测试",
    value: "demo@example.test",
    audience: "connected",
  });
  const id = await submit();
  const read = async (user: string, room = event) =>
    (await call(user, "requests?event_id=" + room + "&include_friends=1", "GET")).json();
  expect(await read(alice)).toMatchObject({ connected: [] });
  expect((await decide(id, bob)).ok).toBe(true);
  expect(await read(bob)).toEqual({ incoming: [], outgoing: [], connected: [alice] });
  expect(await read(alice)).toEqual({ incoming: [], outgoing: [], connected: [bob] });
  expect(await read(alice, host([alice, bob]))).toEqual({
    incoming: [],
    outgoing: [],
    connected: [],
  });
  arrive(event, bob);
  expect(await read(alice)).toEqual({ incoming: [], outgoing: [], connected: [] });
  expect(
    await db.select().from(contactAccessLog).where(eq(contactAccessLog.viewerId, alice)),
  ).toEqual([]);
});

it("限额默认 20，只接受正整数", () => {
  for (const check of [dailyRequestLimit, pendingLimit]) {
    expect(check.parse(undefined)).toBe(20);
    expect(check.parse("3")).toBe(3);
    for (const bad of [0, "", " ", "0", "1.2", 1.2, -1, false, null, Number.MAX_SAFE_INTEGER + 1])
      expect(check.safeParse(bad).success).toBe(false);
  }
});

it("积压可读旧总数，新分组要完整，批量通知最多 500 条且只含编号和版本", () => {
  const user_id = randomUUID();
  const old = { user_id, count: 5 };
  const contract = CONTACT_EXCHANGE.pendingIntroductions.output;
  expect(contract.safeParse({ items: [old] }).success).toBe(true);
  expect(
    contract.safeParse({ items: [{ ...old, with_message: 2, without_message: 3 }] }).success,
  ).toBe(true);
  for (const invalid of [
    { with_message: 5 },
    { with_message: 5, without_message: 1 },
    { with_message: 6, without_message: -1 },
    { count: -1 },
    { count: 0.5 },
  ])
    expect(contract.safeParse({ items: [{ ...old, ...invalid }] }).success).toBe(false);
  const { input, output } = CONTACT_INTERNAL.availableIntroductions;
  const ref = { event_id: randomUUID(), user_id };
  const target = { target_id: randomUUID(), version: 1 };
  expect(input.safeParse({ ...ref, targets: Array(500).fill(target) }).success).toBe(true);
  expect(input.safeParse({ ...ref, targets: Array(501).fill(target) }).success).toBe(false);
  expect(output.safeParse({ available: [{ ...target, message: note }] }).success).toBe(false);
});

it("申请令推荐暂时下线，原来同一笔只取回执，其他提交仍要当前推荐凭据", async () => {
  const { event, alice, bob, submit, send, proofs, arrive } = campus(db);
  const recommendation_id = randomUUID();
  const request_id = randomUUID();
  const ids = { recommendation_id, request_id };
  proofs.set(recommendation_id, {
    event_id: event,
    user_id: alice,
    target_id: bob,
    recommendation_id,
  });
  const id = await submit(alice, bob, event, ids);
  proofs.clear();
  expect(await (await send(alice, bob, event, ids)).json()).toEqual({
    id,
    status: "pending",
    already_sent: true,
  });
  expect(
    (await send(alice, bob, event, { recommendation_id, request_id: randomUUID() })).status,
  ).toBe(403);
  expect(
    (await send(alice, bob, event, { recommendation_id: randomUUID(), request_id })).status,
  ).toBe(409);
  expect((await send(bob, alice, event, ids)).status).toBe(403);
  arrive(event, alice);
  expect((await send(alice, bob, event, ids)).status).toBe(409);
});
