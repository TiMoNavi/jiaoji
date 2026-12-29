import { serviceFixture } from "./app";
import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationOpen, NotificationPage, NotificationRequest } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { notificationPoll } from "../src/consume";
import { createNotifyModule } from "../src";
import { entryReads, notificationFixture, readRoutes } from "./entry";
import { fixture } from "./fixture";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

it("消息只携带业务编号和明确受众，业务正文、跳转和非广播类型全部被拒", () => {
  const { request } = fixture(db);
  expect(NotificationRequest.safeParse(request).success).toBe(true);
  for (const extra of [
    { body: "报名答案" },
    { url: "/private" },
    { recipient_ids: "active" },
    { target_id: "邮箱" },
  ]) {
    expect(NotificationRequest.safeParse({ ...request, ...extra }).success).toBe(false);
  }
});

it("重投、相同版本的新事件、重复收件人不会新增提醒或覆写已读", async () => {
  const { service, event, first, second, request, publish, time } = fixture(db);
  const source = randomUUID();
  await publish({ ...request, recipient_ids: [first, second, first] }, source);
  const original = (await service.page(first, event)).items[0]!;
  await service.read(first, event, original.id);
  const readAt = new Date(time.now).toISOString();
  time.now += 5000;
  await publish(request, source);
  await publish(request);
  await service.read(first, event, original.id);
  expect(await service.page(first, event)).toEqual({
    unread_count: 0,
    items: [{ ...original, read_at: readAt }],
    next_cursor: null,
  });
  expect(await service.summary(second, event)).toMatchObject({
    unread_count: 1,
    items: [{ read_at: null }],
  });
});

it("旧轮次后到不覆盖新轮次，新的操作继续提醒", async () => {
  const { service, event, first, request, publish } = fixture(db);
  await publish({ ...request, version: 2 });
  await publish(request);
  await publish({ ...request, version: 3 });
  expect((await service.page(first, event)).unread_count).toBe(2);
});

it("摘要、未读数、同毫秒翻页与整场已读均限定本人本场", async () => {
  const { service, event, first, second, request, publish } = fixture(db);
  const another = randomUUID();
  for (let version = 1; version <= 5; version++) await publish({ ...request, version });
  await publish({ ...request, event_id: another });
  const left = NotificationPage.parse(await service.page(first, event, { limit: 2 }));
  expect(await service.summary(first, event)).toEqual({ unread_count: 5, items: left.items });
  const right = await service.page(first, event, { cursor: left.next_cursor!, limit: 3 });
  expect(right.next_cursor).toBeNull();
  const ids = [...left.items, ...right.items].map((item) => item.id);
  expect(new Set(ids).size).toBe(5);
  await expect(service.page(second, event, { cursor: ids[0]! })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(service.read(first, another, ids[0]!)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.open(second, event, ids[0]!)).rejects.toMatchObject({ code: "not_found" });
  await service.readAll(first, event);
  expect((await service.summary(first, event)).unread_count).toBe(0);
  expect((await service.summary(first, event)).items).toHaveLength(2);
  expect((await service.summary(first, another)).unread_count).toBe(1);
  expect((await service.summary(second, event)).unread_count).toBe(5);
});

it("未获批或被移出的人仍能看本人审批消息，旧场内提醒去掉类型和目标", async () => {
  const { first, second, event, service, publish, request, members, sources } = fixture(db);
  await publish();
  members.set(first, "removed");
  members.set(second, "pending");
  await publish({ ...request, kind: "approval", target_id: event });
  for (const user of [first, second]) {
    const { items } = await service.page(user, event);
    const old = items.find((item) => item.kind === null)!;
    const approval = items.find((item) => item.kind === "approval")!;
    expect(JSON.stringify(items)).not.toContain(request.target_id);
    expect(JSON.stringify(items)).not.toContain("入队");
    expect(await service.open(user, event, old.id)).toMatchObject({
      status: "forbidden",
      message: expect.stringContaining("主办方"),
    });
    expect(await service.open(user, event, approval.id)).toMatchObject({
      status: "available",
      target: { kind: "approval", target_id: event },
    });
  }
  expect(sources.notificationTarget).not.toHaveBeenCalled();
});

it("打开时重新确认本人权限和目标，依赖不可用不放行，也不误报失效", async () => {
  const { first, event, request, publish, service, sources } = fixture(db);
  await publish();
  const item = (await service.page(first, event)).items[0]!;
  const target = { event_id: event, target_id: request.target_id, kind: request.kind, version: 1 };
  expect(NotificationOpen.parse(await service.open(first, event, item.id))).toEqual({
    status: "available",
    target,
  });
  expect(sources.notificationTarget).toHaveBeenCalledWith({ ...target, user_id: first });
  sources.notificationTarget = async () => ({ available: false });
  const expired = await service.open(first, event, item.id);
  expect(expired).toMatchObject({ status: "expired", message: expect.stringContaining("活动") });
  expect(JSON.stringify(expired)).not.toContain(request.target_id);
  sources.notificationTarget = async () => {
    throw Error("offline");
  };
  await expect(service.open(first, event, item.id)).rejects.toMatchObject({ code: "unavailable" });
  sources.signups.membership = async () => {
    throw Error("offline");
  };
  await expect(service.page(first, event)).rejects.toMatchObject({ code: "unavailable" });
});

it("活动、账号、收件人和 Origin 不可从状态变化或参数中绕过", async () => {
  const { first, second, event, sources, service, publish } = fixture(db);
  await publish();
  const origin = "https://workshop.example";
  const session = vi.fn(async (): Promise<string | null> => null);
  const { register, internal } = createNotifyModule(db, session, origin, sources);
  const { app } = createApp([register, readRoutes(session, origin, entryReads(internal, sources))]);
  const root = "/api/events/" + event + "/notifications";
  const get = (suffix = "") => app.request(root + suffix);
  const post = (suffix: string, sent: string) =>
    app.request(root + suffix, { method: "POST", headers: { Origin: sent } });
  expect((await get()).status).toBe(401);
  session.mockResolvedValue(first);
  const response = await get();
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const id = NotificationPage.parse(await response.json()).items[0]!.id;
  expect((await get("?user_id=" + second)).status).toBe(400);
  expect((await get("?limit=51")).status).toBe(400);
  expect((await post("/read-all", "https://elsewhere.example")).status).toBe(403);
  expect((await get("/" + id + "/open")).status).toBe(200);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  session.mockResolvedValue(second);
  expect((await post("/" + id + "/read", origin)).status).toBe(404);
  expect((await post("/read-all", origin)).status).toBe(204);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  session.mockResolvedValue(first);
  expect((await post("/" + id + "/read", origin)).status).toBe(204);
  expect((await service.summary(first, event)).unread_count).toBe(0);
});

it("空名单不广播，明确的全场公告只给投递时仍在场且账号正常的人", async () => {
  const { first, second, event, service, publish, request, members, deleting } = fixture(db);
  const pending = randomUUID();
  members.set(pending, "pending");
  members.set(second, "left");
  const suspended = randomUUID();
  members.set(suspended, "active");
  deleting.add(suspended);
  const message = { ...request, kind: "announcement" as const };
  await publish({ ...message, recipient_ids: [] });
  expect((await service.summary(first, event)).unread_count).toBe(0);
  await publish({ ...message, recipient_ids: "active" });
  expect((await service.summary(first, event)).unread_count).toBe(1);
  for (const person of [pending, second, suspended]) {
    expect((await service.summary(person, event)).unread_count).toBe(0);
  }
  await publish({ ...request, recipient_ids: [pending, second] });
  expect((await service.summary(second, event)).unread_count).toBe(0);
});

it("服务中断、重启和重复消费后补一次，不阻塞后来的消息", async () => {
  const { first, event, service, queue, request, sources, time } = fixture(db);
  const source = randomUUID();
  const original = sources.signups.activeMembers;
  sources.signups.activeMembers = async () => {
    throw Error("offline");
  };
  await queue(request, source);
  await service.flush();
  expect((await service.summary(first, event)).unread_count).toBe(0);
  sources.signups.activeMembers = original;
  const restarted = notificationFixture(db, sources);
  await queue({ ...request, target_id: randomUUID() });
  await restarted.flush();
  expect((await restarted.summary(first, event)).unread_count).toBe(1);
  time.now += 60_000;
  await restarted.flush();
  await queue(request, source);
  expect(await restarted.flush()).toBe(0);
  expect((await restarted.summary(first, event)).unread_count).toBe(2);
});

it("时段变化只认活动服务的当前修订，旧提醒打开后提示回活动", async () => {
  const { first, event, service, consume, sources } = fixture(db);
  const phase = { event_id: event, phase_id: "onsite" };
  await consume("event.phase.changed", phase);
  await consume("event.phase.changed", { ...phase, phase_version: 2 });
  await service.flush();
  expect((await service.summary(first, event)).unread_count).toBe(0);
  await consume("event.phase.changed", { ...phase, phase_version: 3 });
  await service.flush();
  const item = (await service.summary(first, event)).items[0]!;
  expect(await service.open(first, event, item.id)).toMatchObject({
    status: "available",
    target: { kind: "phase", version: 3, target_id: event },
  });
  sources.events.context = async () => ({ context: { id: event, phase_version: 4 } });
  expect(await service.open(first, event, item.id)).toMatchObject({
    status: "expired",
    message: expect.stringContaining("活动"),
  });
});

it("注销只清本人，重放旧注销请求不会误删，清场同时清掉还在排队的消息", async () => {
  const { first, second, event, service, consume, publish, queue, request, deleting } = fixture(db);
  await publish();
  const payload = { user_id: first, requested_at: request.occurred_at };
  await consume("account.deletion_requested", payload);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  await queue({ ...request, version: 2 });
  deleting.add(first);
  await consume("account.deletion_requested", payload);
  await service.flush();
  expect((await service.summary(first, event)).unread_count).toBe(0);
  expect((await service.summary(second, event)).unread_count).toBe(2);
  await queue({ ...request, version: 3 });
  await consume("event.deleted", { event_id: event });
  expect(await service.flush()).toBe(0);
  expect((await service.summary(second, event)).unread_count).toBe(0);
});
it("核验过的收件人若同时注销，写入前重读名单，旧消息不会复活", async () => {
  const { first, second, event, service, consume, queue, request, deleting, sources } = fixture(db);
  const cards = sources.identity.cards;
  sources.identity.cards = async (input) => {
    const prior = await cards(input);
    deleting.add(first);
    await consume("account.deletion_requested", {
      user_id: first,
      requested_at: request.occurred_at,
    });
    sources.identity.cards = cards;
    return prior;
  };
  await queue({ ...request, kind: "announcement", recipient_ids: "active" });
  await service.flush();
  await service.flush();
  expect((await service.summary(first, event)).unread_count).toBe(0);
  expect((await service.summary(second, event)).unread_count).toBe(1);
});

it("活动被撤销、无成员记录或目标暂未接入时，不回传原始目标", async () => {
  const { first, event, service, publish, sources, members } = fixture(db);
  await publish();
  const { id } = (await service.page(first, event)).items[0]!;
  sources.notificationTarget = undefined;
  expect(await service.open(first, event, id)).toMatchObject({ status: "expired" });
  members.delete(first);
  await expect(service.page(first, event)).rejects.toMatchObject({ code: "forbidden" });
  expect(await service.open(first, event, id)).toMatchObject({ status: "forbidden" });
  sources.events.gates = async () => ({ events: [] });
  expect(await service.open(first, event, id)).toMatchObject({ status: "expired" });
  await expect(service.page(first, event)).rejects.toMatchObject({ code: "not_found" });
});

it("进程入口只向获授权的内部调用方返回摘要，与本人登录后的列表一致", async () => {
  const { first, event, service, publish, request } = fixture(db);
  for (let version = 1; version <= 3; version++) await publish({ ...request, version });
  const { app, token } = serviceFixture(db, first, event);
  const summary = (auth: string) =>
    app.request("/internal/notify/summary", {
      method: "POST",
      headers: { Authorization: "Bearer " + auth },
      body: JSON.stringify({ user_id: first, event_id: event }),
    });
  expect((await summary("unknown")).status).toBe(401);
  expect(await (await summary(token)).json()).toEqual(await service.summary(first, event));
  const path = "/api/events/" + event + "/notifications?limit=2";
  expect((await app.request(path)).status).toBe(401);
  const result = await app.request(path, { headers: { Cookie: "session=fictional" } });
  expect(await result.json()).toEqual(await service.page(first, event, { limit: 2 }));
});

it("Redis 暂不可用或消费组重建后会恢复轮询，正常轮询不重复建组", async () => {
  const failure = Error("offline");
  const ensureGroup = vi.fn(async () => {}).mockRejectedValueOnce(failure);
  const poll = vi.fn(async () => 1).mockRejectedValueOnce(failure);
  const retry = notificationPoll({ ensureGroup, poll });
  await expect(retry()).rejects.toThrow("offline");
  expect(poll).not.toHaveBeenCalled();
  await expect(retry()).rejects.toThrow("offline");
  await expect(retry()).resolves.toBe(1);
  await expect(retry()).resolves.toBe(1);
  expect(ensureGroup).toHaveBeenCalledTimes(3);
});
