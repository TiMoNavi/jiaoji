import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest } from "@jiaoji/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog, contactGrants } from "../src/db";
import { campus, note } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function notices(eventId: string) {
  const rows = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.key, eventId), eq(outbox.topic, "notification.requested")))
    .orderBy(outbox.id);
  return rows.map((row) => NotificationRequest.parse(row.payload));
}

const append = { action: "append", message: "  " + note + " " };
const withdraw = { action: "withdraw" };
const defer = { action: "defer" };
const reason = { message: "我想请教如何折叠桥面。" };

it("写明理由的申请只创建一次，反向点击只提示来件，先放着后仍能同意", async () => {
  const { submit, call, api, send, inbox, alice, bob, event, decide } = campus(db);
  const id = await submit(alice, bob, event, reason);
  const sent = {
    id,
    status: "pending",
    message: reason.message,
    event_id: event,
    supplemented: false,
  };
  expect(await inbox(bob)).toMatchObject({
    incoming: [{ ...sent, requesterId: alice }],
    contacts: [],
  });
  expect(await inbox(alice)).toMatchObject({
    outgoing: [{ ...sent, targetId: bob }],
    contacts: [],
  });
  const repeat = await send(alice, bob, event);
  expect(await repeat.json()).toEqual({ id, status: "pending", already_sent: true });
  const opposite = await send(bob, alice, event, reason);
  expect(await opposite.json()).toEqual({ id, status: "incoming", already_sent: true });
  expect(await api.connected({ a: alice, b: bob })).toEqual({ connected: false });
  const before = await inbox(alice);
  expect(await (await call(bob, "requests/" + id, "PATCH", defer)).json()).toEqual({
    id,
    status: "pending",
  });
  expect(await inbox(alice)).toEqual(before);
  expect(await api.pendingIntroductions({ user_ids: [bob] })).toEqual({
    items: [{ user_id: bob, count: 1, without_message: 0, with_message: 1 }],
  });
  expect(await notices(event)).toHaveLength(1);
  expect((await decide(id, bob)).status).toBe(200);
  expect(await api.connected({ a: alice, b: bob })).toEqual({ connected: true });
  expect(await notices(event)).toHaveLength(2);
  expect((await call(alice, "requests/" + id, "PATCH", withdraw)).status).toBe(409);
});

async function originalNotice(event: string, bob: string, grant_id: string) {
  const notice = (await notices(event))[0]!;
  return {
    event_id: event,
    user_id: bob,
    target_id: grant_id,
    version: notice.version,
    kind: notice.kind,
  };
}

it("补句只成功一次，保留原申请理由，静默撤回后两人收件箱、通知与来件资格同时移除", async () => {
  const { submit, call, api, inbox, alice, bob, event, decide, send } = campus(db);
  const request_id = randomUUID();
  const grant_id = await submit(alice, bob, event, { ...reason, request_id });
  const route = "requests/" + grant_id;
  const input = { event_id: event, user_id: bob, grant_id };
  const opened = await originalNotice(event, bob, grant_id);
  expect(await api.incomingSource(input)).toEqual({ sender_id: alice });
  expect(await api.notificationTarget(opened)).toEqual({ available: true });
  expect(await (await call(alice, route, "PATCH", append)).json()).toEqual({
    id: grant_id,
    status: "pending",
  });
  expect((await call(alice, route, "PATCH", append)).status).toBe(409);
  expect(await inbox(bob)).toMatchObject({
    incoming: [{ id: grant_id, message: reason.message + "\n" + note, supplemented: true }],
  });
  expect(await api.pendingIntroductions({ user_ids: [bob] })).toEqual({
    items: [{ user_id: bob, count: 1, without_message: 0, with_message: 1 }],
  });
  expect(await (await call(alice, route, "PATCH", withdraw)).json()).toEqual({
    id: grant_id,
    status: "revoked",
  });
  for (const user of [alice, bob])
    expect(await inbox(user)).toEqual({
      pending_limit: 20,
      incoming: [],
      outgoing: [],
      contacts: [],
    });
  expect(await api.notificationTarget(opened)).toEqual({ available: false });
  expect(await api.incomingSource(input)).toEqual({ sender_id: null });
  expect(await api.pending({ event_id: event, user_id: bob })).toEqual({ count: 0 });
  expect((await decide(grant_id, bob)).ok).toBe(false);
  expect((await send(alice, bob, event, { request_id, ...reason })).status).toBe(409);
  expect(await notices(event)).toHaveLength(1);
});

it("请求双方各自操作，非法组合、超长留言、越权和重新入场均被拒绝", async () => {
  const { submit, send, call, alice, bob, charlie, event, arrive, api } = campus(db);
  expect((await send(alice, bob, event, { message: "桥".repeat(501) })).status).toBe(422);
  const grant_id = await submit();
  const path = "requests/" + grant_id;
  for (const msg of [
    { ...withdraw, message: note },
    { ...append, decision: "accepted" },
    { ...append, message: " " },
    { ...append, message: "桥".repeat(501) },
    { action: "defer", decision: "ignored" },
  ])
    expect((await call(alice, path, "PATCH", msg)).status).toBe(422);
  for (const actor of [bob, charlie]) {
    for (const action of [withdraw, append])
      expect((await call(actor, path, "PATCH", action)).status).toBe(404);
  }
  expect((await call(alice, path, "PATCH", defer)).status).toBe(404);
  expect((await call(alice, path, "PATCH", append)).status).toBe(200);
  expect((await call(alice, path, "PATCH", append)).status).toBe(409);
  for (const user_id of [alice, charlie])
    expect(await api.incomingSource({ event_id: event, user_id, grant_id })).toEqual({
      sender_id: null,
    });
  expect(await api.incomingSource({ event_id: randomUUID(), user_id: bob, grant_id })).toEqual({
    sender_id: null,
  });
  arrive(event, alice);
  expect((await call(alice, path, "PATCH", withdraw)).status).toBe(404);
  expect((await call(bob, path, "PATCH", defer)).status).toBe(404);
  expect(await api.incomingSource({ event_id: event, user_id: bob, grant_id })).toEqual({
    sender_id: null,
  });
});

it("同意和撤回并发只生效一个，两个补句不能互相覆盖", async () => {
  const { submit, call, decide, alice, bob, event, api } = campus(db);
  const id = await submit(alice, bob, event, reason);
  const change = (body: object) => call(alice, "requests/" + id, "PATCH", body);
  const added = await Promise.all([change(append), change({ ...append, message: "另一句" })]);
  expect(added.map((r) => r.status).sort()).toEqual([200, 409]);
  const [cancel, accept] = await Promise.all([change(withdraw), decide(id, bob)]);
  expect([cancel, accept].filter((r) => r.ok)).toHaveLength(1);
  const [grant] = await db.select().from(contactGrants).where(eq(contactGrants.id, id));
  expect(grant?.status).toBe(accept.ok ? "accepted" : "revoked");
  expect(await api.connected({ a: alice, b: bob })).toEqual({ connected: accept.ok });
  expect(await notices(event)).toHaveLength(accept.ok ? 2 : 1);
});

it("上海自然日按每人每场限 20 次，额满只能重试原申请，补句与撤回都不退额度", async () => {
  const at = new Date("2035-02-01T15:59:59.999Z");
  const { alice, bob, charlie, submit, send, event, call, host, arrive } = campus(db, {
    clock: () => new Date(at),
    withdrawResendLimit: 2,
  });
  const first = await submit(alice, bob, event, reason);
  expect((await call(alice, "requests/" + first, "PATCH", append)).ok).toBe(true);
  for (let index = 1; index < 19; index++) {
    const peer = randomUUID();
    arrive(event, peer);
    await submit(alice, peer, event, reason);
  }
  const request_id = randomUUID();
  const latest = await submit(alice, charlie, event, { ...reason, request_id });
  expect((await send(alice, charlie, event, { ...reason, request_id })).status).toBe(200);
  expect((await call(alice, "requests/" + latest, "PATCH", withdraw)).ok).toBe(true);
  const denied = await send(alice, charlie, event, reason);
  expect(denied.status).toBe(429);
  expect(await denied.json()).toMatchObject({
    error: { code: "rate_limited", message: expect.stringMatching(/20.*好友申请/) },
  });
  expect((await send(bob, charlie, event, reason)).status).toBe(201);
  const other = host([alice, charlie]);
  const extra = await submit(alice, charlie, other, reason);
  await call(alice, "requests/" + extra, "PATCH", withdraw);
  expect((await send(alice, charlie, event, { message: "桥".repeat(500) })).status).toBe(429);
  expect((await send(alice, charlie, event, reason)).status).toBe(429);
  at.setTime(at.getTime() + 1);
  expect((await send(alice, charlie, event, reason)).status).toBe(201);
});

it("可调最后一个名额，两个不同对象并发不能超发，重复与反向不受限", async () => {
  const { send, alice, bob, charlie, event } = campus(db, { dailyRequestLimit: 1 });
  const recipients = [bob, charlie];
  const responses = await Promise.all(recipients.map((id) => send(alice, id, event, reason)));
  expect(responses.map((r) => r.status).sort()).toEqual([201, 429]);
  const recipient = recipients[responses.findIndex((r) => r.ok)]!;
  const pending = await send(alice, recipient, event, reason);
  expect(pending.status).toBe(200);
  expect(await pending.json()).toMatchObject({ already_sent: true, status: "pending" });
  expect(await (await send(recipient, alice, event, reason)).json()).toMatchObject({
    already_sent: true,
    status: "incoming",
  });
  expect(await notices(event)).toHaveLength(1);
});

it("通知按收件人、场次、入场和原版本批量核对，重复不扩增，失效不回显", async () => {
  const { submit, api, alice, bob, charlie, event, traffic, calls, decide, arrive } = campus(db);
  const first = await submit();
  const second = await submit(charlie, bob, event, reason);
  const [a, b] = (await notices(event)).map(({ target_id, version }) => ({ target_id, version }));
  const ref = { event_id: event, user_id: bob };
  const targets = [a!, b!, a!, { ...a!, version: a!.version + 1 }];
  const before = { ...traffic, roster: calls.roster };
  const current = await api.availableIntroductions({ ...ref, targets });
  expect(current.available).toHaveLength(2);
  expect(current.available).toEqual(expect.arrayContaining([a, b]));
  expect({ ...traffic, roster: calls.roster }).toEqual({
    ...before,
    gates: before.gates + 1,
    cards: before.cards + 1,
    roster: before.roster + 1,
  });
  for (const changed of [{ event_id: randomUUID() }, { user_id: alice }])
    expect(await api.availableIntroductions({ ...ref, ...changed, targets })).toEqual({
      available: [],
    });
  expect(
    await api.availableIntroductions({ ...ref, targets: [{ ...a!, version: a!.version + 1 }] }),
  ).toEqual({ available: [] });
  await decide(first, bob);
  expect(await api.availableIntroductions({ ...ref, targets })).toEqual({ available: [b] });
  expect(await api.incomingSource({ ...ref, grant_id: first })).toEqual({ sender_id: null });
  arrive(event, charlie);
  expect(await api.availableIntroductions({ ...ref, targets })).toEqual({ available: [] });
  expect(await api.incomingSource({ ...ref, grant_id: second })).toEqual({ sender_id: null });
});

it("批量核对中撤回以最新状态为准，依赖异常不能假装来信已失效", async () => {
  const { submit, api, services, event, bob } = campus(db);
  const id = await submit();
  const { version } = (await notices(event))[0]!;
  const ref = { event_id: event, user_id: bob };
  const check = () => api.availableIntroductions({ ...ref, targets: [{ target_id: id, version }] });
  const roster = services.signups.roster;
  services.signups.roster = async () => {
    throw new Error("虚构名册故障");
  };
  await expect(check()).rejects.toThrow("虚构名册故障");
  services.signups.roster = async (input) => {
    await db
      .update(contactGrants)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(eq(contactGrants.id, id));
    return roster(input);
  };
  expect(await check()).toEqual({ available: [] });
});

it("刷卡只取当前场次和入场的待办编号，不含正文和渠道", async () => {
  const { alice, bob, charlie, event, call, book, submit, decide, host, arrive } = campus(db);
  const first = await submit();
  const second = await submit(charlie, alice, event);
  await submit(bob, charlie, event);
  const path = "requests?event_id=" + event;
  const read = async () => (await call(alice, path, "GET")).json();
  const otherUser = randomUUID();
  const other = host([alice, otherUser]);
  await submit(otherUser, alice, other);
  expect(await read()).toEqual({
    incoming: [{ id: second, requesterId: charlie, event_id: event, status: "pending" }],
    outgoing: [{ id: first, targetId: bob, event_id: event, status: "pending" }],
  });
  for (const user of [bob, charlie])
    await book.add(user, {
      kind: "email",
      audience: "connected",
      label: "纸桥",
      value: "mock@bridge.test",
    });
  await decide(first, bob);
  await decide(second, alice);
  expect(await read()).toEqual({ incoming: [], outgoing: [] });
  arrive(other, otherUser);
  expect(await (await call(alice, "requests?event_id=" + other, "GET")).json()).toEqual({
    incoming: [],
    outgoing: [],
  });
  expect(
    await db.select().from(contactAccessLog).where(eq(contactAccessLog.viewerId, alice)),
  ).toEqual([]);
});

it("按对方筛选时其他联系不解密、不计入访问，错误编号不能退化为全量读取", async () => {
  const { alice, bob, charlie, event, call, book, submit, decide } = campus(db);
  for (const user of [bob, charlie]) {
    await book.add(user, {
      kind: "email",
      audience: "connected",
      label: "纸桥",
      value: "test@bridge.test",
    });
    await decide(await submit(alice, user, event), user);
  }
  const log = () =>
    db
      .select({ id: contactAccessLog.ownerId })
      .from(contactAccessLog)
      .where(eq(contactAccessLog.viewerId, alice));
  expect(await log()).toEqual([]);
  const selected = await call(alice, "inbox?peer_id=" + bob, "GET");
  const result = await selected.json();
  expect(result).toMatchObject({
    contacts: [{ user_id: bob }],
    incoming: [],
    outgoing: [{ targetId: bob }],
  });
  expect(await log()).toEqual([{ id: bob }]);
  for (const bad of ["requests", "requests?event_id=bad", "inbox?peer_id=bad", "inbox?peer_id="])
    expect((await call(alice, bad, "GET")).status).toBe(422);
  expect(await log()).toEqual([{ id: bob }]);
});

it("结束时停止补句、撤回、处理，来信卡和通知都不能再打开", async () => {
  const at = new Date("2036-03-01T00:00:00Z");
  const { submit, call, api, alice, bob, event, decide, published } = campus(db, {
    clock: () => at,
  });
  const grant_id = await submit(alice, bob, event, reason);
  published.get(event)!.ends_at = at.toISOString();
  const route = "requests/" + grant_id;
  for (const command of [append, withdraw])
    expect((await call(alice, route, "PATCH", command)).status).toBe(409);
  expect((await decide(grant_id, bob)).status).toBe(409);
  const ref = { event_id: event, user_id: bob };
  expect(await api.incomingSource({ ...ref, grant_id })).toEqual({ sender_id: null });
  expect(
    await api.availableIntroductions({
      ...ref,
      targets: [{ target_id: grant_id, version: at.getTime() }],
    }),
  ).toEqual({ available: [] });
  expect(await (await call(bob, "requests?event_id=" + event, "GET")).json()).toEqual({
    incoming: [],
    outgoing: [],
  });
});

it("通知写入失败不计额度，恢复后同一请求可重试，发申请占用名额而反向回执不占名额", async () => {
  const { alice, bob, charlie, event, send, submit, call } = campus(db, { dailyRequestLimit: 1 });
  const id = await submit(alice, bob, event);
  expect(await (await send(bob, alice, event, reason)).json()).toMatchObject({
    id,
    status: "incoming",
  });
  const request = { request_id: randomUUID(), ...reason };
  await db.execute(
    sql`alter table shared.outbox add constraint test_blank_outbox check (topic <> 'notification.requested') not valid`,
  );
  try {
    expect((await send(bob, charlie, event, request)).ok).toBe(false);
  } finally {
    await db.execute(sql`alter table shared.outbox drop constraint test_blank_outbox`);
  }
  const second = await submit(bob, charlie, event, request);
  expect((await send(bob, charlie, event, request)).status).toBe(200);
  expect((await call(bob, "requests/" + second, "PATCH", withdraw)).ok).toBe(true);
  expect((await send(bob, charlie, event, reason)).status).toBe(429);
  expect((await send(alice, charlie, event, reason)).status).toBe(429);
  expect(await notices(event)).toHaveLength(2);
});
