import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { notifications } from "../src/db";
import { targetResolver } from "../src/targets";
import { fixture } from "./fixture";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

function room() {
  const data = fixture(db);
  const { members, sources, request, event, first } = data;
  const joined = new Map<string, string>();
  const host = randomUUID();
  members.set(host, "active");
  const gate = { status: "published" };
  sources.events.gates = async () => ({ events: [{ id: event, status: gate.status }] });
  sources.signups.membership = async ({ user_id }) => ({
    member: members.has(user_id)
      ? {
          event_id: event,
          state: members.get(user_id)!,
          role: user_id === host ? "organizer" : "member",
          joined_at: joined.get(user_id) ?? null,
        }
      : null,
  });
  const provider = vi.fn(async () => ({ available: true }));
  const other = vi.fn(async () => ({ available: false }));
  sources.notificationTarget = targetResolver({ event: provider, activity: other });
  const notice = { ...request, target_id: event, recipient_ids: [first] };
  const cancellation = { ...notice, kind: "event_cancelled" as const };
  const change = { ...notice, kind: "event_change" as const };
  const promoted = { ...notice, kind: "waitlist_promoted" as const };
  return { ...data, joined, host, gate, provider, other, change, cancellation, promoted };
}

it("改时间引起的时段变更可静默，改动仅通知保存当时在名单里且仍有资格的人", async () => {
  const { first, second, event, change, host, members, deleting, publish, service, consume } =
    room();
  const phase = { event_id: event, phase_version: 3, phase_id: "onsite" };
  await consume("event.phase.changed", { ...phase, silent: true });
  expect(await service.flush()).toBe(0);
  const pending = randomUUID();
  const suspended = randomUUID();
  members.set(pending, "pending");
  members.set(suspended, "active");
  deleting.add(suspended);
  const message = { ...change, recipient_ids: [host, first, pending, suspended, first] };
  await publish(message);
  await publish(message);
  await publish({ ...message, target_id: randomUUID(), version: 2 });
  expect(await service.summary(first, event)).toMatchObject({
    unread_count: 1,
    items: [{ kind: "event_change" }],
  });
  for (const user of [host, second, pending, suspended])
    expect(await service.summary(user, event)).toEqual({ items: [], unread_count: 0 });
  await consume("event.phase.changed", { ...phase, silent: false });
  expect(await service.flush()).toBe(1);
  expect((await service.summary(first, event)).unread_count).toBe(2);
});

it("两次改动的投递乱序，先前版本恢复时只补一次，旧副本不覆盖已读", async () => {
  const { first, event, change, publish, service, time, provider, other } = room();
  provider.mockRejectedValueOnce(new Error("offline"));
  await publish(change);
  expect(await service.flush()).toBe(0);
  await publish({ ...change, version: 2 });
  const newest = (await service.page(first, event)).items[0]!;
  await service.read(first, event, newest.id);
  time.now += 61000;
  expect(await service.flush()).toBe(1);
  await publish(change);
  const page = await service.page(first, event);
  expect(page.items).toHaveLength(2);
  expect(page.unread_count).toBe(1);
  const old = page.items.find((row) => !row.read_at)!;
  expect(await service.open(first, event, old.id)).toMatchObject({
    status: "available",
    target: { event_id: event, target_id: event, version: 1, kind: "event_change" },
  });
  expect(other).not.toHaveBeenCalled();
  provider.mockResolvedValueOnce({ available: false });
  expect(await service.open(first, event, old.id)).toMatchObject({ status: "expired" });
});

it("取消后只能看到本人的一条取消通知，旧目标、旧游标及申请编号都不能复用", async () => {
  const { event, first, second, publish, service, gate, change, cancellation, sources } = room();
  await publish(change);
  const old = (await service.page(first, event)).items[0]!;
  gate.status = "cancelled";
  sources.signups.activeMembers = async () => ({ ids: [] });
  await publish(cancellation);
  await publish(cancellation);
  await publish({ ...change, version: 2 });
  const page = await service.page(first, event);
  expect(page).toMatchObject({ unread_count: 1, items: [{ kind: "event_cancelled" }] });
  const id = page.items[0]!.id;
  expect(await service.summary(first, event)).toEqual({ items: page.items, unread_count: 1 });
  expect(await service.summary(second, event)).toEqual({ items: [], unread_count: 0 });
  expect(await service.internal.targets({ user_id: first, event_id: event })).toEqual({
    targets: [],
  });
  expect(await service.open(first, event, old.id)).toMatchObject({ status: "expired" });
  await expect(service.page(first, event, { cursor: old.id })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(service.read(first, event, old.id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.open(second, event, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.open(first, randomUUID(), id)).rejects.toMatchObject({ code: "not_found" });
  await service.readAll(first, event);
  expect((await service.summary(first, event)).unread_count).toBe(0);
  const [original] = await db.select().from(notifications).where(eq(notifications.id, old.id));
  expect(original!.readAt).toBeNull();
});

it("取消核实未入场的报名人，创建者、已退出、移出、陌生及停用账号均无投递", async () => {
  const { members, first, second, event, host, deleting, gate, cancellation, publish, service } =
    room();
  const [left, removed, stranger, suspended] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ] as const;
  members.set(first, "pending");
  members.set(second, "waitlisted");
  members.set(left, "left");
  members.set(removed, "removed");
  members.set(suspended, "active");
  deleting.add(suspended);
  gate.status = "cancelled";
  await publish({ ...cancellation, recipient_ids: [...members.keys(), stranger] });
  const rows = await db.select().from(notifications).where(eq(notifications.eventId, event));
  expect(rows.map((row) => row.recipientId).sort()).toEqual([first, second].sort());
  for (const user of [host, left, removed, stranger])
    await expect(service.page(user, event)).rejects.toMatchObject({ code: "forbidden" });
  for (const user of [first, second]) {
    const [item] = (await service.page(user, event)).items;
    expect(item!.title).toBe("活动已取消");
    expect(await service.open(user, event, item!.id)).toEqual({
      status: "available",
      target: { event_id: event, target_id: event, version: 1, kind: "event_cancelled" },
    });
    await service.read(user, event, item!.id);
    expect((await service.page(user, event)).unread_count).toBe(0);
    members.set(user, "left");
    expect(await service.open(user, event, item!.id)).toMatchObject({ status: "forbidden" });
  }
});

it("取消投递和翻页都复核本场版本，服务故障可恢复，错误目标没有后门", async () => {
  const { first, event, cancellation, gate, service, publish, provider, time } = room();
  await publish(cancellation);
  gate.status = "cancelled";
  await publish({ ...cancellation, target_id: randomUUID() });
  provider.mockResolvedValueOnce({ available: false });
  await publish(cancellation);
  expect((await service.page(first, event)).items).toHaveLength(0);
  provider.mockRejectedValueOnce(new Error("私密原文"));
  await publish(cancellation);
  time.now += 61000;
  expect(await service.flush()).toBe(1);
  const item = (await service.page(first, event)).items[0]!;
  expect(item.kind).toBe("event_cancelled");
  provider.mockRejectedValueOnce(new Error("私密原文"));
  await expect(service.read(first, event, item.id)).rejects.toMatchObject({ code: "unavailable" });
  provider.mockResolvedValue({ available: false });
  expect(await service.summary(first, event)).toEqual({ items: [], unread_count: 0 });
  expect(await service.open(first, event, item.id)).toMatchObject({ status: "expired" });
  provider.mockResolvedValue({ available: true });
  expect((await service.summary(first, event)).unread_count).toBe(1);
});

it("本人审核进入候补有进度，真正递补时只通知一次，候补或其他人不收取", async () => {
  const { first, second, event, promoted, service, joined, members, publish } = room();
  members.set(first, "waitlisted");
  members.set(second, "waitlisted");
  await publish({ ...promoted, kind: "approval" });
  const approval = (await service.page(first, event)).items[0]!;
  expect(approval.kind).toBe("approval");
  expect(await service.open(first, event, approval.id)).toMatchObject({ status: "available" });
  await service.read(first, event, approval.id);
  members.set(first, "active");
  joined.set(first, promoted.occurred_at);
  const message = { ...promoted, recipient_ids: [first, second], version: 2 };
  await publish(message);
  await publish(message);
  expect((await service.page(second, event)).items).toEqual([]);
  const page = await service.page(first, event);
  expect(page.unread_count).toBe(1);
  const item = page.items.find((row) => row.kind === "waitlist_promoted")!;
  expect(await service.open(first, event, item.id)).toEqual({
    status: "available",
    target: { kind: "waitlist_promoted", event_id: event, target_id: event, version: 2 },
  });
  members.set(first, "left");
  expect(await service.open(first, event, item.id)).toMatchObject({ status: "forbidden" });
});

it("新报名不收上次的递补和改期，旧链接不打开、不计未读，不被整场标读", async () => {
  const { first, event, service, publish, joined, change, promoted, time, sources } = room();
  joined.set(first, promoted.occurred_at);
  await publish(promoted);
  await publish(change);
  const old = (await service.page(first, event)).items;
  expect(old).toHaveLength(2);
  joined.set(first, new Date(time.now + 1).toISOString());
  await publish({ ...promoted, version: 2 });
  await publish({ ...change, version: 2 });
  expect(await service.summary(first, event)).toEqual({ items: [], unread_count: 0 });
  for (const row of old) {
    expect(await service.open(first, event, row.id)).toMatchObject({ status: "expired" });
    await expect(service.read(first, event, row.id)).rejects.toMatchObject({ code: "not_found" });
  }
  await service.readAll(first, event);
  const rows = await db.select().from(notifications).where(eq(notifications.eventId, event));
  expect(rows.map((row) => row.readAt)).toEqual([null, null]);
  sources.signups.membership = async () => ({
    member: { event_id: randomUUID(), state: "active", role: "member" },
  });
  await expect(service.page(first, event)).rejects.toMatchObject({ code: "forbidden" });
});

it("各类定向通知都必须提供保存时的收件人，不能在消费时改成广播", () => {
  const { change, cancellation, promoted } = room();
  for (const request of [change, cancellation, promoted]) {
    expect(NotificationRequest.safeParse({ ...request, recipient_ids: "active" }).success).toBe(
      false,
    );
    expect(NotificationRequest.safeParse({ ...request, reason: "私密内容" }).success).toBe(false);
  }
});

it("主页通知按原名单发送，撤下后不补发，仍兼容旧版的全场公告", async () => {
  const { first, second, host, event, change, provider, service, publish } = room();
  const notice = { ...change, kind: "announcement" as const, recipient_ids: [first, host] };
  await publish(notice);
  const item = (await service.page(first, event)).items[0]!;
  expect(item.kind).toBe("announcement");
  expect((await service.page(second, event)).items).toEqual([]);
  expect((await service.page(host, event)).items).toEqual([]);
  provider.mockResolvedValue({ available: false });
  await publish({ ...notice, version: 2 });
  expect((await service.page(first, event)).items).toEqual([item]);
  expect(await service.open(first, event, item.id)).toMatchObject({ status: "expired" });
  provider.mockResolvedValue({ available: true });
  await publish({ ...notice, version: 3, recipient_ids: "active" });
  expect((await service.page(host, event)).unread_count).toBe(1);
  expect((await service.page(second, event)).unread_count).toBe(1);
});

it("审批、递补与取消不能拿另一场报名资格投递，退场后延迟的递补也不能恢复", async () => {
  const { event, first, gate, promoted, cancellation, sources, publish, service, members, time } =
    room();
  const membership = sources.signups.membership;
  sources.signups.membership = async () => ({
    member: {
      state: "active",
      event_id: randomUUID(),
      role: "member",
      joined_at: promoted.occurred_at,
    },
  });
  await publish({ ...promoted, kind: "approval" });
  await publish(promoted);
  gate.status = "cancelled";
  await publish(cancellation);
  gate.status = "published";
  sources.signups.membership = vi.fn(membership).mockRejectedValueOnce(new Error("离线"));
  await publish(promoted);
  members.set(first, "left");
  time.now += 61000;
  expect(await service.flush()).toBe(1);
  const rows = await db.select().from(notifications).where(eq(notifications.eventId, event));
  expect(rows).toEqual([]);
});

it("重新申请待审核时不展示、补发或标读旧决定，获批后保留已读审批历史", async () => {
  const { first, event, service, publish, members, joined, change, time } = room();
  const approval = { ...change, kind: "approval" as const };
  members.set(first, "left");
  await publish(approval);
  const read = (await service.page(first, event)).items[0]!;
  await service.read(first, event, read.id);
  await publish({ ...approval, version: 2 });
  const old = (await service.page(first, event)).items.find((item) => !item.read_at)!;
  members.set(first, "pending");
  await publish({ ...approval, version: 3 });
  expect(await service.summary(first, event)).toEqual({ items: [], unread_count: 0 });
  expect(await service.open(first, event, old.id)).toMatchObject({ status: "expired" });
  await expect(service.read(first, event, old.id)).rejects.toMatchObject({ code: "not_found" });
  await service.readAll(first, event);
  const rows = await db.select().from(notifications).where(eq(notifications.eventId, event));
  expect(rows.map((row) => row.version).sort()).toEqual([1, 2]);
  members.set(first, "active");
  const now = new Date(time.now + 1).toISOString();
  joined.set(first, now);
  await publish({ ...approval, version: 4 });
  await publish({ ...approval, version: 5, occurred_at: now });
  const page = await service.page(first, event);
  expect(page.unread_count).toBe(1);
  expect(page.items).toMatchObject([{ read_at: null }, { id: read.id }]);
  expect(await service.open(first, event, read.id)).toMatchObject({ status: "expired" });
});

it("有本次申请的最小决定版本时，同毫秒的旧提醒被排除，本轮通过后递补保留两条", async () => {
  const { first, event, sources, service, publish, members, joined, promoted, time } = room();
  const lookup = sources.signups.membership;
  sources.signups.membership = async (input) => {
    const { member } = await lookup(input);
    return { member: member && { ...member, first_decision_version: 3 } };
  };
  const approval = { ...promoted, kind: "approval" as const };
  members.set(first, "waitlisted");
  await publish(approval);
  expect((await service.page(first, event)).items).toEqual([]);
  await publish({ ...approval, version: 3 });
  members.set(first, "active");
  const now = new Date(time.now + 1).toISOString();
  joined.set(first, now);
  await publish({ ...promoted, version: 2, occurred_at: now });
  await publish({ ...promoted, version: 4, occurred_at: now });
  expect(await service.summary(first, event)).toMatchObject({
    unread_count: 2,
    items: [{ kind: "waitlist_promoted" }, { kind: "approval" }],
  });
});
