import { randomUUID } from "node:crypto";
import { processedEvents, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { newFactId, Uuid } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { refreshRoom, seat } from "./fixtures/refresh-consumer";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => database?.pg.close());

it("发布、撤回、事实权限调整和推荐授权分别刷新，携带当前在场活动并保留反向索引查找", async () => {
  const s = refreshRoom(db);
  s.memberships.mockResolvedValue({
    items: [
      seat(s.event),
      seat(s.event.toUpperCase()),
      seat(s.other),
      seat(randomUUID(), "pending"),
      seat(randomUUID(), "left"),
    ],
  });
  const user_id = s.user;
  s.send("profile.published", { user_id, scope: "global", pub_no: 4 });
  s.send("profile.withdrawn", { user_id, fact_ids: [newFactId()] });
  for (const change of ["audience_tightened", "audience_loosened", "ai_use_changed", "upsert"]) {
    s.send("profile.fact.changed", { user_id, fact_ids: [newFactId()], change, event_id: s.event });
  }
  for (const granted of [false, true]) {
    s.send("consent.changed", { user_id, purpose: "match", granted, policy_version: "fixture" });
  }
  await s.poll();
  expect(s.profileChanged).toHaveBeenCalledTimes(8);
  expect(s.memberships).toHaveBeenCalledWith({ user_id });
  for (const [user, change, events] of s.profileChanged.mock.calls) {
    expect(user).toBe(s.user);
    expect(Uuid.safeParse(change).success).toBe(true);
    expect(events).toEqual([s.event, s.other]);
  }
  expect(s.pending.size).toBe(0);
  expect(s.changed).not.toHaveBeenCalled();
});

it("切时段及离场立即刷新，待审、其他用途协议和注销清理不误触发独立消费组", async () => {
  const s = refreshRoom(db);
  const event_id = s.event;
  const user_id = s.user;
  s.send("event.phase.changed", { event_id, phase_id: "build", phase_version: 1 });
  for (const state of ["left", "removed", "pending"])
    s.send("event.member.changed", { event_id, user_id, state });
  s.send("consent.changed", {
    user_id,
    purpose: "terms",
    granted: true,
    policy_version: "fixture",
  });
  s.send("event.deleted", { event_id });
  s.send("account.deletion_requested", { user_id, requested_at: "2027-01-01T00:00:00Z" });
  expect(await s.poll()).toBe(7);
  expect(s.changed).toHaveBeenCalledTimes(3);
  expect(s.profileChanged).not.toHaveBeenCalled();
  expect(s.attendance).not.toHaveBeenCalled();
  expect(s.xgroup).toHaveBeenCalledWith("CREATE", s.key, "match-refresh", "0", "MKSTREAM");
  expect(s.pending.size).toBe(0);
});

it("签到和新入场都只上报现场去重人数。即使开启的签到暂时没人也不能用报名数替代", async () => {
  const s = refreshRoom(db);
  const ids = Array.from({ length: 10 }, () => String(randomUUID()));
  s.pool
    .mockResolvedValueOnce({ ids: [...ids, ids[0]!.toUpperCase()] })
    .mockResolvedValueOnce({ ids: [] });
  s.send("activity.checkin.changed", { event_id: s.event });
  s.send("event.member.changed", { event_id: s.event, user_id: s.user, state: "active" });
  await s.poll();
  expect(s.pool).toHaveBeenCalledWith({ event_id: s.event, scope: "checked_in" });
  expect(s.attendance.mock.calls).toEqual([
    [s.event, 10],
    [s.event, 0],
  ]);
  expect(s.changed).not.toHaveBeenCalled();
  expect(s.counts).not.toHaveBeenCalled();
});

it("只有没启用签到才退回当场活跃人数，排除待审和主办方", async () => {
  const s = refreshRoom(db);
  s.pool.mockResolvedValue({ ids: null });
  s.counts.mockResolvedValueOnce({ items: [{ event_id: s.event, active: 12, pending: 40 }] });
  s.send("event.member.changed", { event_id: s.event, user_id: s.user, state: "active" });
  s.send("activity.checkin.changed", { event_id: s.other });
  await s.poll();
  expect(s.counts).toHaveBeenCalledWith({ event_ids: [s.event] });
  expect(s.attendance.mock.calls).toEqual([
    [s.event, 12],
    [s.other, 0],
  ]);
});

it("别场计数、非法数量和查签到失败不当作本场到场，恢复后可重试", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const s = refreshRoom(db);
  s.send("activity.checkin.changed", { event_id: s.event });
  s.pool.mockRejectedValueOnce(new Error("activity 读取失败")).mockResolvedValue({ ids: null });
  s.counts
    .mockResolvedValueOnce({ items: [{ event_id: s.other, active: 18, pending: 0 }] })
    .mockResolvedValueOnce({ items: [{ event_id: s.event, active: -1, pending: 0 }] })
    .mockResolvedValueOnce({ items: [{ event_id: s.event, active: 10, pending: 0 }] });
  await s.poll();
  expect(s.counts).not.toHaveBeenCalled();
  await s.poll();
  await s.poll();
  expect(s.attendance).not.toHaveBeenCalled();
  expect(s.pending.size).toBe(1);
  await s.restart().poll();
  expect(s.attendance.mock.calls).toEqual([[s.event, 10]]);
  expect(s.pending.size).toBe(0);
});

it("同一投递跨实例重试保持同一更新编号，数据库确认前失败不吞，确认后重放不重复", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const s = refreshRoom(db);
  const message = { event_id: s.event, phase_id: "demo" };
  const source = `activity:${randomUUID()}:123`;
  s.send("event.phase.changed", message, source);
  s.changed.mockRejectedValueOnce(new Error("不应外泄的底层参数"));
  await s.poll();
  expect(s.pending.size).toBe(1);
  await s.restart().poll();
  s.send("event.phase.changed", message, source);
  await s.restart().poll();
  expect(s.changed).toHaveBeenCalledTimes(2);
  expect(s.changed.mock.calls[0]).toEqual(s.changed.mock.calls[1]);
  expect(Uuid.safeParse(s.changed.mock.calls[0]![1]).success).toBe(true);
  expect(JSON.stringify(logged.mock.calls)).not.toContain("不应外泄");
  expect(s.pending.size).toBe(0);
});

it("既有清理组已收过相同编号不挡刷新，确认后丢失回执也只更新一次", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const s = refreshRoom(db);
  const id = s.send("event.phase.changed", { event_id: s.event, phase_id: "demo" });
  await db.insert(processedEvents).values({ eventId: id, consumer: "match-retention" });
  s.xack.mockRejectedValueOnce(new Error("回执遗失"));
  await s.poll();
  expect(s.pending.size).toBe(1);
  await s.restart().poll();
  const records = await db.select().from(processedEvents).where(eq(processedEvents.eventId, id));
  expect(records.map((item) => item.consumer).sort()).toEqual(["match-refresh", "match-retention"]);
  expect(s.changed).toHaveBeenCalledTimes(1);
  expect(s.pending.size).toBe(0);
});

it("授权收紧后入场查询超时仍先清已知关联，恢复后补上本场，日志不带底层资料", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const s = refreshRoom(db, 50);
  s.memberships
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockRejectedValueOnce(new Error("私密报名资料"))
    .mockResolvedValue({ items: [seat(s.event)] });
  s.send("consent.changed", {
    user_id: s.user,
    purpose: "match",
    granted: false,
    policy_version: "fixture",
  });
  await s.poll();
  await s.poll();
  expect(s.pending.size).toBe(1);
  const first = s.profileChanged.mock.calls[0]!;
  expect(first[0]).toBe(s.user);
  expect(first[2] ?? []).toEqual([]);
  await s.restart().poll();
  expect(s.profileChanged).toHaveBeenLastCalledWith(s.user, first[1], [s.event]);
  expect(s.pending.size).toBe(0);
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(/私密报名资料/u);
});

it("消息总线重建后自动恢复独立消费组，故障不带连接信息", async () => {
  const s = refreshRoom(db);
  await s.poll();
  s.xautoclaim.mockRejectedValueOnce(new Error("NOGROUP 私有连接信息"));
  await expect(s.poll()).rejects.toThrow(/^推荐更新暂不可用/u);
  s.send("activity.checkin.changed", { event_id: s.event });
  await s.poll();
  expect(s.xgroup).toHaveBeenCalledTimes(2);
  expect(s.attendance).toHaveBeenCalledWith(s.event, 0);
});
