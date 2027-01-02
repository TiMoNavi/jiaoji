import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { Redis } from "ioredis";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { deletionConsumer } from "../src/retention/deleted";
import { due, ended, item, rows, scenario, seed } from "./fixtures/retention";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

const empty = { needs: [], shares: [], meetings: [], usage: [], cards: [] };

it("满 30 天同一毫秒才冻结，按绝对时刻复核，不改别场或回头改汇总", async () => {
  const s = scenario(db),
    id = s.first,
    other = randomUUID();
  const owner = await seed(db, id);
  await seed(db, other, owner.userId);
  const before = await rows(db, id),
    foreign = await rows(db, other);
  s.gates.get(id)!.ends_at = "2027-01-01T08:00:00+08:00";
  s.state.now = due - 1;
  expect(await s.sweep()).toBe(0);
  expect(await rows(db, id)).toEqual(before);
  s.state.now = due;
  s.sources.signups.roster = async () => ({
    members: [{ id: owner.userId, admission_id: owner.admissionId, role: "member" }],
  });
  s.cleanup.mockImplementation(async () => {
    expect(await rows(db, id)).toMatchObject({ ...empty, total: 1, summary: expect.any(Array) });
    expect(s.eraseEvent).toHaveBeenCalledTimes(1);
    return { cleaned: true };
  });
  expect(await s.sweep()).toBe(1);
  expect(s.cleanup).toHaveBeenCalledWith({ event_id: id, ends_at: ended, summary_complete: true });
  const summary = JSON.stringify((await rows(db, id)).summary);
  expect(summary).toContain("少于 5");
  expect(summary).not.toContain(owner.userId);
  expect(summary).not.toContain("拍摄搭档");
  expect(await rows(db, other)).toEqual(foreign);
  expect(await s.instance().sweep()).toBe(0);
  expect(s.cleanup).toHaveBeenCalledTimes(1);
  expect(s.attendance).toHaveBeenCalledTimes(1);
});

it("清单覆盖没有反馈和需要的活动，翻页走到最后，某场汇总依赖断开不耽搁别场", async () => {
  const s = scenario(db, 2),
    first = s.first,
    second = s.events[1]!;
  await seed(db, first);
  const before = await rows(db, first);
  const page = vi
    .spyOn(s.sources.events, "retentionDue")
    .mockImplementation(async ({ cursor }) =>
      cursor
        ? { items: [item(second)], next_cursor: null }
        : { items: [item(first)], next_cursor: first },
    );
  s.attendance.mockRejectedValueOnce(Error("虚构私密说明"));
  await expect(s.sweep()).rejects.toMatchObject({ code: "unavailable" });
  expect(page.mock.calls).toEqual([[{ limit: 100 }], [{ cursor: first, limit: 100 }]]);
  expect(await rows(db, first)).toEqual(before);
  expect(await rows(db, second)).toMatchObject({ ...empty, summary: expect.any(Array) });
  expect(s.cleanup).toHaveBeenCalledTimes(1);
  expect(s.cleanup.mock.calls[0]![0].event_id).toBe(second);
  expect(await s.sweep()).toBe(1);
  expect(s.cleanup).toHaveBeenCalledTimes(2);
});

it("名单清理失败后保留已冻结数字，重试无需再次获取报名、签到，不重计需要", async () => {
  const s = scenario(db);
  await seed(db, s.first);
  s.cleanup.mockRejectedValueOnce(new AppError("not_found", "虚构错误"));
  await expect(s.sweep()).rejects.toMatchObject({ code: "unavailable" });
  const stored = await rows(db, s.first);
  expect(stored).toMatchObject({ ...empty, total: 1, summary: expect.any(Array) });
  s.attendance.mockRejectedValue(Error("已不能再读签到"));
  expect(await s.instance().sweep()).toBe(1);
  expect(await rows(db, s.first)).toEqual(stored);
  expect(s.cleanup).toHaveBeenCalledTimes(2);
  expect(s.attendance).toHaveBeenCalledTimes(1);
});

it("回调失败时不通知名单清理，重试可以完整清理", async () => {
  const s = scenario(db);
  await seed(db, s.first);
  s.eraseEvent.mockRejectedValueOnce(Error("虚构错误"));
  await expect(s.sweep()).rejects.toMatchObject({ code: "unavailable" });
  expect(s.cleanup).not.toHaveBeenCalled();
  expect((await rows(db, s.first)).cards).toHaveLength(1);
  expect(await s.sweep()).toBe(1);
  expect(await rows(db, s.first)).toMatchObject({ ...empty, total: 1 });
});

it("活动时间与清单不同、时间无效或活动仍是草稿时不能删除", async () => {
  const s = scenario(db);
  await seed(db, s.first);
  const before = await rows(db, s.first),
    gate = s.gates.get(s.first)!;
  for (const date of ["2026-12-30T00:00:00Z", "错误日期", ended]) {
    gate.ends_at = date;
    if (date === ended) gate.status = "draft";
    await expect(s.sweep()).rejects.toMatchObject({ code: "unavailable" });
    expect(await rows(db, s.first)).toEqual(before);
  }
  expect(s.cleanup).not.toHaveBeenCalled();
  expect(s.eraseEvent).not.toHaveBeenCalled();
});

it("分页游标不前进会终止并报告，下次重读首批", async () => {
  const s = scenario(db);
  const page = vi
    .spyOn(s.sources.events, "retentionDue")
    .mockResolvedValueOnce({ items: [item(s.first)], next_cursor: s.first })
    .mockResolvedValueOnce({ items: [item(s.first)], next_cursor: s.first })
    .mockRejectedValueOnce(Error("虚构私密说明"));
  await expect(s.sweep()).rejects.toMatchObject({ code: "unavailable" });
  expect(page).toHaveBeenCalledTimes(2);
  await expect(s.sweep()).rejects.not.toThrow(/虚构私密说明/);
  expect(page).toHaveBeenLastCalledWith({ limit: 100 });
  expect(s.cleanup).toHaveBeenCalledTimes(1);
});

it("名单服务在中途发现活动已删时，必须向活动服务核实，汇总也不能保留", async () => {
  const s = scenario(db);
  await seed(db, s.first);
  s.cleanup.mockImplementationOnce(async () => {
    s.gates.delete(s.first);
    throw new AppError("not_found", "活动不存在");
  });
  await expect(s.sweep()).resolves.toBe(1);
  expect(await rows(db, s.first)).toEqual({ ...empty, summary: undefined, total: undefined });
  expect(s.values.size).toBe(0);
});

it("重复注销、撤销注销、缓存失败后重试及双向推荐清理均不影响其他成员", async () => {
  const s = scenario(db),
    id = s.first,
    user = randomUUID(),
    peer = randomUUID(),
    other = randomUUID();
  await seed(db, id, user, peer);
  await seed(db, id, peer, user);
  await seed(db, id, other, peer);
  const before = await rows(db, id);
  const send = (key: string = randomUUID()) =>
    s.queue("account.deletion_requested", { user_id: user, requested_at: ended }, key);
  send();
  await s.poll();
  expect(s.eraseUser).not.toHaveBeenCalled();
  s.deleting.add(user);
  const replay = randomUUID();
  send(replay);
  s.eraseUser.mockRejectedValueOnce(Error("虚构私密说明"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await s.poll();
    expect(JSON.stringify(log.mock.calls)).not.toContain("虚构私密说明");
  } finally {
    log.mockRestore();
  }
  expect(await rows(db, id)).toEqual(before);
  expect(s.acknowledge).toHaveBeenCalledTimes(1);
  send(replay);
  send(replay);
  await s.poll();
  const final = await rows(db, id);
  for (const people of [final.usage, final.needs, final.shares, final.meetings])
    expect(people.sort()).toEqual([peer, other].sort());
  expect(final.cards).toEqual([[other, peer]]);
  expect(s.acknowledge).toHaveBeenCalledTimes(3);
  expect(s.eraseUser.mock.calls.map(([who]) => who)).toEqual([user, user]);
});

it("删场信号先核实活动，重投不会删别场，已冻结汇总与完成标记一并清除", async () => {
  const s = scenario(db),
    id = s.first,
    other = randomUUID();
  await s.ensureGroup();
  await seed(db, id);
  await seed(db, other);
  const before = await rows(db, id),
    foreign = await rows(db, other);
  const send = (key: string = randomUUID()) => s.queue("event.deleted", { event_id: id }, key);
  send();
  await s.poll();
  expect(await rows(db, id)).toEqual(before);
  await s.sweep();
  expect(s.values.size).toBe(1);
  s.gates.delete(id);
  const same = randomUUID();
  send(same);
  send(same);
  await s.poll();
  expect(await rows(db, id)).toEqual({ ...empty, summary: undefined, total: undefined });
  expect(s.values.size).toBe(0);
  expect(await rows(db, other)).toEqual(foreign);
  expect(s.eraseEvent.mock.calls.map(([who]) => who)).toEqual([id, id]);
});

it("未经到期清理的活动确认删除后，所有本场明细也一起删除", async () => {
  const s = scenario(db);
  await seed(db, s.first);
  s.queue("event.deleted", { event_id: s.first });
  s.gates.delete(s.first);
  await s.poll();
  expect(await rows(db, s.first)).toEqual({ ...empty, total: undefined, summary: undefined });
  expect(s.eraseEvent.mock.calls.map(([who]) => who)).toEqual([s.first]);
  expect(s.cleanup).not.toHaveBeenCalled();
});

it("短暂的分页故障有超时，后续检查从头恢复", async () => {
  const s = scenario(db);
  vi.spyOn(s.sources.events, "retentionDue").mockImplementationOnce(() => new Promise(() => {}));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const check = expect(s.sweep()).rejects.toMatchObject({ code: "unavailable" });
    await vi.advanceTimersByTimeAsync(6_001);
    await check;
    expect(s.cleanup).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
  expect(await s.sweep()).toBe(1);
});

it("消费组丢失后自动恢复，注销旧事件重读不重复处理", async () => {
  const s = scenario(db),
    user = randomUUID();
  const create = vi.spyOn(s.redis, "xgroup");
  const read = vi.spyOn(s.redis, "xreadgroup");
  s.deleting.add(user);
  const send = () =>
    s.queue("account.deletion_requested", { user_id: user, requested_at: ended }, "fiction:01");
  send();
  expect(await s.poll()).toBe(1);
  read.mockRejectedValueOnce(Error("NOGROUP"));
  await expect(s.poll()).rejects.toMatchObject({ code: "unavailable" });
  send();
  expect(await s.poll()).toBe(1);
  expect(create).toHaveBeenCalledTimes(2);
  expect(s.eraseUser).toHaveBeenCalledTimes(1);
});

const url = process.env.TEST_REDIS_URL;
function openRedis() {
  return new Redis(url!, { connectTimeout: 5_000, commandTimeout: 5_000, maxRetriesPerRequest: 1 });
}

function redisLane() {
  const redis = openRedis();
  const s = scenario(db),
    stream = "test:retention:" + randomUUID(),
    user = randomUUID(),
    id = randomUUID();
  const instance = () =>
    deletionConsumer(
      {
        db,
        redis,
        sources: s.sources,
        eraseUser: s.eraseUser,
        eraseEvent: s.eraseEvent,
        clock: () => new Date(due),
      },
      { stream, retryAfterMs: 0, instance: randomUUID() },
    );
  const payload = JSON.stringify({ user_id: user, requested_at: ended });
  const send = () =>
    redis.xadd(
      stream,
      "*",
      "id",
      id,
      "topic",
      "account.deletion_requested",
      "key",
      "fixture",
      "payload",
      payload,
    );
  return { redis, s, user, instance, stream, send };
}

it.skipIf(!url)("真实 Redis Streams 恢复未确认注销，重复投递不重复执行", async () => {
  const { redis, s, user, instance, stream, send } = redisLane();
  try {
    await seed(db, s.first, user);
    s.deleting.add(user);
    await instance().ensureGroup();
    await redis.expire(stream, 600);
    await send();
    await redis.xreadgroup(
      "GROUP",
      "match-retention",
      "offline",
      "COUNT",
      1,
      "STREAMS",
      stream,
      ">",
    );
    const pending = async () =>
      ((await redis.xpending(stream, "match-retention")) as [number, ...unknown[]])[0];
    expect(await pending()).toBe(1);
    const restarted = instance();
    await restarted.ensureGroup();
    expect(await restarted.poll()).toBe(1);
    expect(await pending()).toBe(0);
    await send();
    expect(await restarted.poll()).toBe(1);
    expect(s.eraseUser).toHaveBeenCalledTimes(1);
    expect(await rows(db, s.first)).toMatchObject(empty);
  } finally {
    redis.disconnect();
  }
});

it.skipIf(!url)("真实 Redis 下两实例同时清理并重启，不重复请求名单；失败后释放重试", async () => {
  const redis = openRedis();
  const s = scenario(db),
    a = s.instance(redis),
    b = s.instance(redis);
  const key = "jiaoji:match:retention:" + s.first;
  try {
    s.cleanup.mockRejectedValueOnce(Error("临时故障"));
    await expect(a.sweep()).rejects.toMatchObject({ code: "unavailable" });
    expect(await redis.get(key)).toBeNull();
    expect((await Promise.all([a.sweep(), b.sweep()])).sort()).toEqual([0, 1]);
    expect(s.cleanup).toHaveBeenCalledTimes(2);
    expect(await redis.get(key)).toBe(String(Date.parse(ended)));
    expect(await s.instance(redis).sweep()).toBe(0);
  } finally {
    await redis.del(key);
    await redis.quit();
  }
});
