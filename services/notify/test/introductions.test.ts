import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationOpen, NotificationPage, type NotificationRequest } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { notifications } from "../src/db";
import { createNotifyService, type NotifySources } from "../src/service";
import { serviceFixture } from "./app";
import { fixture } from "./fixture";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

const start = Date.parse("2026-12-26T11:04:58.000Z");
type Check = NonNullable<NotifySources["availableIntroductions"]>;

function room() {
  const state = fixture(db);
  const { first, event, request, sources } = state;
  const gone = new Set<string>();
  const check = vi.fn<Check>(async ({ targets }) => ({
    available: targets.filter((item) => !gone.has(item.target_id)),
  }));
  sources.availableIntroductions = check;
  sources.notificationTarget = async ({ target_id }) => ({ available: !gone.has(target_id) });
  function invite(offset: number, recipient: string = first, eventId: string = event) {
    return {
      ...request,
      event_id: eventId,
      recipient_ids: [recipient],
      target_id: randomUUID(),
      version: start + offset,
      kind: "introduction",
      occurred_at: new Date(start + offset).toISOString(),
    } satisfies NotificationRequest;
  }
  return { ...state, gone, check, invite };
}

const inboxTarget = (event: string) => ({
  status: "available",
  target: { event_id: event, kind: "introduction", target_id: event, version: 1 },
});

it("多人跨整点陆续发来请求，乱序、重复投递仅算一条，不附带个人信息", async () => {
  const { invite, service, publish, event, first, check } = room();
  const arrivals = [invite(0), invite(3000), invite(10000)];
  for (const message of [arrivals[1]!, arrivals[0]!, arrivals[1]!, arrivals[2]!])
    await publish(message);
  const page = NotificationPage.parse(await service.page(first, event));
  expect(page).toEqual({
    items: [
      {
        id: expect.any(String),
        kind: "introduction",
        title: "有 3 人想认识你",
        occurred_at: arrivals[2]!.occurred_at,
        read_at: null,
      },
    ],
    unread_count: 1,
    next_cursor: null,
  });
  expect(check).toHaveBeenCalledExactlyOnceWith({
    user_id: first,
    event_id: event,
    targets: arrivals.map(({ target_id, version }) => ({ target_id, version })),
  });
  const opened = NotificationOpen.parse(await service.open(first, event, page.items[0]!.id));
  expect(opened).toEqual(inboxTarget(event));
  for (const row of arrivals) expect(JSON.stringify([page, opened])).not.toContain(row.target_id);
  expect(await service.summary(first, event)).toEqual({ items: page.items, unread_count: 1 });
});

it("部分撤回时只显示剩余请求，旧链接不转指别人，全部撤回或到期后清空", async () => {
  const { first, event, publish, service, gone, invite } = room();
  const [a, b, c] = [invite(0), invite(1), invite(2)] as const;
  await publish(a);
  const initial = await service.summary(first, event);
  await publish(b);
  await publish(c);
  const latest = (await service.page(first, event)).items[0]!;
  gone.add(b.target_id);
  expect((await service.page(first, event)).items).toEqual([
    { ...latest, title: "有 2 人想认识你" },
  ]);
  gone.add(c.target_id);
  expect(await service.summary(first, event)).toEqual(initial);
  expect(await service.open(first, event, latest.id)).toEqual(inboxTarget(event));
  gone.add(a.target_id);
  expect(await service.summary(first, event)).toEqual({ items: [], unread_count: 0 });
  expect(await service.open(first, event, latest.id)).toMatchObject({ status: "expired" });
  expect(await service.page(first, event)).toEqual({
    items: [],
    unread_count: 0,
    next_cursor: null,
  });
});

it("已撤回的单人链接不会改指后来的请求，空批次仍允许按原游标翻页和标读", async () => {
  const { first, event, invite, publish, service, gone } = room();
  const prior = invite(0);
  await publish(prior);
  const original = (await service.page(first, event)).items[0]!;
  gone.add(prior.target_id);
  const next = invite(2000);
  await publish(next);
  const current = (await service.page(first, event)).items[0]!;
  expect(current.id).not.toBe(original.id);
  expect(current.title).toBe(original.title);
  expect(current.occurred_at).toBe(next.occurred_at);
  expect(await service.open(first, event, original.id)).toMatchObject({ status: "expired" });
  expect(await service.open(first, event, current.id)).toEqual(inboxTarget(event));
  await service.read(first, event, original.id);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  gone.add(next.target_id);
  await service.read(first, event, current.id);
  expect(await service.page(first, event, { cursor: current.id })).toEqual({
    items: [],
    unread_count: 0,
    next_cursor: null,
  });
});

it("标记当前这批不会吞掉点开后才到的请求，重复操作不改已读时间", async () => {
  const { first, event, publish, service, invite, time, gone } = room();
  const messages = [invite(0), invite(10), invite(20)] as const;
  await publish(messages[0]);
  await publish(messages[1]);
  const [old] = (await service.page(first, event)).items;
  await publish(messages[2]);
  await service.read(first, event, old!.id);
  const readAt = new Date(time.now).toISOString();
  time.now += 5000;
  await service.read(first, event, old!.id);
  const page = await service.page(first, event);
  expect(page).toMatchObject({
    unread_count: 1,
    items: [{ title: "有 3 人想认识你", read_at: null }],
  });
  gone.add(messages[2].target_id);
  expect(await service.summary(first, event)).toEqual({
    unread_count: 0,
    items: [{ ...old, read_at: readAt }],
  });
  gone.clear();
  await service.read(first, event, page.items[0]!.id);
  await publish(messages[2]);
  expect(await service.summary(first, event)).toEqual({
    unread_count: 0,
    items: [{ ...page.items[0], read_at: new Date(time.now).toISOString() }],
  });
});

it("同一毫秒也能按合并项翻页，不合并回应、其他活动和别人的通知", async () => {
  const { first, second, event, invite, service, publish } = room();
  const other = randomUUID();
  const item = invite(0);
  await publish(item);
  await publish(invite(0));
  await publish({ ...item, kind: "introduction_result" });
  await publish(invite(0, second));
  await publish(invite(0, first, other));
  const left = await service.page(first, event, { limit: 1 });
  const right = await service.page(first, event, { cursor: left.next_cursor!, limit: 1 });
  expect(left.unread_count).toBe(2);
  expect(right.unread_count).toBe(2);
  expect(right.next_cursor).toBeNull();
  const both = [...left.items, ...right.items];
  expect(both.map((item) => item.kind).sort()).toEqual(["introduction", "introduction_result"]);
  expect((await service.summary(first, event)).items).toEqual(both);
  const id = both.find((row) => row.kind === "introduction")!.id;
  await expect(service.read(second, event, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.open(first, other, id)).rejects.toMatchObject({ code: "not_found" });
  await service.read(first, event, id);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  await service.readAll(first, event);
  expect((await service.summary(first, event)).unread_count).toBe(0);
  expect((await service.summary(second, event)).unread_count).toBe(1);
  expect((await service.summary(first, other)).unread_count).toBe(1);
});

it("五分钟从首条起算，边界另起一批，配置可调，撤回页末消息不会重复翻出同组", async () => {
  const { first, event, service, sources, gone, invite, publish } = room();
  const last = invite(300_100);
  for (const entry of [invite(0), invite(299_999), invite(300_000), last]) await publish(entry);
  const page = await service.page(first, event, { limit: 1 });
  expect(page.unread_count).toBe(2);
  expect(page.items[0]?.title).toBe("有 2 人想认识你");
  gone.add(last.target_id);
  const next = await service.page(first, event, { cursor: page.next_cursor!, limit: 1 });
  expect(next.items[0]?.title).toBe("有 2 人想认识你");
  expect(next.next_cursor).toBeNull();
  gone.clear();
  const shorter = createNotifyService(db, { ...sources, introductionWindowMs: 1 });
  expect((await shorter.summary(first, event)).unread_count).toBe(4);
  expect(() => createNotifyService(db, { ...sources, introductionWindowMs: 0 })).toThrow("正整数");
});

it("撤权时不查联系人，重入后按本人本场和当前版本核实，故障不使用旧授权", async () => {
  const { service, first, event, invite, publish, check, members } = room();
  const target = invite(2000);
  await publish(invite(0));
  await publish(target);
  const { id } = (await service.page(first, event)).items[0]!;
  check.mockClear();
  members.set(first, "removed");
  expect(await service.summary(first, event)).toEqual({ items: [], unread_count: 0 });
  expect(await service.open(first, event, id)).toMatchObject({ status: "forbidden" });
  expect(check).not.toHaveBeenCalled();
  members.set(first, "active");
  check.mockResolvedValue({
    available: [{ target_id: target.target_id, version: target.version + 1 }],
  });
  expect(await service.open(first, event, id)).toMatchObject({ status: "expired" });
  expect((await service.page(first, event)).items).toEqual([]);
  check.mockRejectedValue(Error("私密资料"));
  await expect(service.open(first, event, id)).rejects.toMatchObject({
    code: "unavailable",
    message: expect.stringContaining("重试"),
  });
  await expect(service.page(first, event)).rejects.toMatchObject({ code: "unavailable" });
});

it("501 条同场请求仅发两次批量核验，批量切分不拆散同组", async () => {
  const { first, event, check, invite, service } = room();
  const rows = Array.from({ length: 501 }, (_, index) => {
    const request = invite(index);
    return {
      sourceId: randomUUID(),
      eventId: event,
      recipientId: first,
      targetId: request.target_id,
      version: request.version,
      kind: request.kind,
      occurredAt: new Date(request.occurred_at),
    };
  });
  await db.insert(notifications).values(rows);
  expect(await service.summary(first, event)).toMatchObject({
    unread_count: 1,
    items: [{ title: "有 501 人想认识你" }],
  });
  expect(check.mock.calls.map(([input]) => input.targets.length)).toEqual([500, 1]);
});

it("本机逐条复核只显示仍有效的请求，目标缺失时不公开任何原编号", async () => {
  const { first, event, sources, invite, service, publish } = room();
  const before = invite(0);
  await publish(before);
  await publish(invite(60));
  sources.availableIntroductions = undefined;
  sources.notificationTarget = async ({ target_id }) => ({
    available: target_id === before.target_id,
  });
  const page = await service.page(first, event);
  expect(page.items).toMatchObject([
    { title: "你收到了一条介绍请求", occurred_at: before.occurred_at },
  ]);
  const { id } = page.items[0]!;
  expect(await service.open(first, event, id)).toMatchObject({
    target: { target_id: before.target_id },
  });
  sources.notificationTarget = undefined;
  expect((await service.page(first, event)).items).toEqual([]);
  expect(await service.open(first, event, id)).toMatchObject({ status: "expired" });
});

it("正式装配的列表和打开都走联系服务批量授权，不接受夹带内容的回应", async () => {
  const { first, event, publish, invite } = room();
  const requests = [invite(0), invite(1)];
  for (const entry of requests) await publish(entry);
  const { app, replies } = serviceFixture(db, first, event);
  const path = "/internal/contact/availableIntroductions";
  const available = requests.map(({ target_id, version }) => ({ target_id, version }));
  replies[path] = { available };
  const root = "/api/events/" + event + "/notifications";
  const get = (suffix = "") =>
    app.request(root + suffix, { headers: { Cookie: "session=fictional" } });
  const page = NotificationPage.parse(await (await get()).json());
  expect(page.items).toMatchObject([{ title: "有 2 人想认识你" }]);
  const open = "/" + page.items[0]!.id + "/open";
  expect(await (await get(open)).json()).toEqual(inboxTarget(event));
  replies[path] = { available, contact: "私密资料" };
  const response = await get(open);
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("私密资料");
});
