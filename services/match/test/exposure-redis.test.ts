import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createExposureLimits, decideExposure, type PendingSource } from "@jiaoji/match";

const url = process.env.TEST_REDIS_URL;
const hour = 3_600_000;
const date = Date.parse("2026-12-22T00:00:00Z");
const at = date + 2 * hour;
const viewerId = randomUUID(),
  eventId = randomUUID();

function sample() {
  const blocked = new Map<string, number>();
  const connection = { offline: false };
  const contact: PendingSource = {
    pendingIntroductions: vi.fn(async ({ user_ids }: { user_ids: string[] }) => {
      if (connection.offline) throw Error("contact 暂时不可用");
      return { items: user_ids.map((user_id) => ({ user_id, count: blocked.get(user_id) ?? 0 })) };
    }),
  };
  return { blocked, connection, contact, prefix: "test:exposure:" + randomUUID() };
}

function request(ids: string[], surface: "discover" | "dialogue" | "team" = "discover", now = at) {
  return {
    viewerId,
    eventId,
    surface,
    at: now,
    limit: 10,
    candidates: ids.map((userId) => ({ userId, tier: 2 })),
  };
}

const check = it.skipIf(!url);
const redis = createClient({ url });
beforeAll(async () => {
  if (url) await redis.connect();
});
afterAll(async () => {
  if (url) await redis.quit();
});

function setup() {
  const fixture = sample();
  const limits = () => createExposureLimits(redis, fixture.contact, fixture.prefix);
  return { ...fixture, api: limits(), other: limits() };
}

check("真实计数从19到20再回19，三入口同步暂停和恢复，无法核对也不展示", async () => {
  const { api, blocked, connection } = setup();
  const id = randomUUID();
  const show = async (now: number) => {
    const result = [];
    for (const surface of ["discover", "team", "dialogue"] as const) {
      result.push(await api.claim(request([id], surface, now)));
    }
    return result;
  };
  blocked.set(id, 19);
  expect(await show(at)).toEqual(Array(3).fill({ ids: [id], unavailable: false }));
  blocked.set(id, 20);
  expect(await show(at + hour)).toEqual(Array(3).fill({ ids: [], unavailable: false }));
  blocked.set(id, 19);
  expect(await show(at + hour)).toEqual(Array(3).fill({ ids: [id], unavailable: false }));
  connection.offline = true;
  expect(await show(at + 2 * hour)).toEqual(Array(3).fill({ ids: [], unavailable: true }));
  connection.offline = false;
  expect((await api.claim(request([id]))).ids).toEqual([id]);
});

check("按积压合计决定是否记曝光，已满时补一句仍暂停，处理后恢复", async () => {
  const id = randomUUID();
  const counts = { with_message: 4, without_message: 15 };
  const contact: PendingSource = {
    async pendingIntroductions() {
      return {
        items: [{ user_id: id, count: counts.with_message + counts.without_message, ...counts }],
      };
    },
  };
  const api = createExposureLimits(redis, contact, sample().prefix);
  const ledger = api.dialogue(at);
  const record = () => ledger.recordExposure([id], at);
  await ledger.load!([id]);
  expect(decideExposure(id, ledger)).toBeUndefined();
  expect(await record()).toEqual([id]);
  counts.without_message++;
  expect((await api.claim(request([id]))).ids).toEqual([]);
  counts.without_message--;
  counts.with_message++;
  expect(await record()).toEqual([]);
  counts.with_message--;
  expect(await record()).toEqual([id]);
  await ledger.load!([id]);
  expect(ledger.windowCount(id)).toBe(2);
  expect(ledger.personalCount!(id)).toBe(2);
});

check("对话与队伍共用每小时3和UTC每天12，发现计数独立，换活动不能重置", async () => {
  const { api, other } = setup();
  const id = randomUUID();
  const claim = async (now: number) =>
    (await other.claim({ ...request([id], "dialogue", now), eventId: randomUUID() })).ids;
  for (let offset = 0; offset < 4; offset++) {
    const now = at + offset * hour;
    for (let pass = 0; pass < 3; pass++) expect(await claim(now)).toEqual([id]);
    expect((await api.claim(request([id], "team", now + hour - 1))).ids).toEqual([]);
  }
  expect(await claim(date + 24 * hour - 1)).toEqual([]);
  expect((await api.claim(request([id], "discover", date + 24 * hour - 1))).ids).toEqual([id]);
  expect(await claim(date + 24 * hour)).toEqual([id]);
  const batch = Array.from({ length: 8 }, () => randomUUID());
  expect((await api.claim(request(batch, "dialogue"))).ids).toHaveLength(4);
});

check("偏好跨实例即时生效，免打扰保留，较低个人上限按 UTC 当日合并所有入口并原子检查", async () => {
  const { api, other } = setup();
  const id = randomUUID();
  const ledger = api.dialogue(at);
  await ledger.load!([id]);
  await other.setPreferences(id, { quiet: true }, at);
  expect((await api.preferences(id, date + 24 * hour)).quiet).toBe(true);
  expect(await ledger.recordExposure([id], at)).toEqual([]);
  expect((await api.claim(request([id]))).ids).toEqual([]);
  await other.setPreferences(id, { quiet: false, maxIntrosToday: 2 }, at);
  expect(await api.preferences(id, at)).toEqual({ quiet: false, maxIntrosToday: 2 });
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      (i % 2 ? api : other).claim(request([id], i % 2 ? "discover" : "dialogue")),
    ),
  );
  expect(results.flatMap((r) => r.ids)).toHaveLength(2);
  await ledger.load!([id]);
  expect(decideExposure(id, ledger)).toBe("personal_limit");
  expect((await other.claim(request([id], "discover", at + hour))).ids).toEqual([]);
  expect((await api.claim(request([id], "discover", date + 24 * hour))).ids).toEqual([id]);
});

check("先选更互补的人，再按同等适合者的本场曝光轮换，缺额和重复不造假", async () => {
  const { api, blocked } = setup();
  const good = randomUUID(),
    best = randomUUID(),
    busy = randomUUID(),
    hobby = randomUUID();
  blocked.set(busy, 20);
  const other = randomUUID();
  const batch = {
    ...request([]),
    limit: 1,
    candidates: [
      { userId: other, tier: 0 },
      { userId: busy, tier: 3 },
      { userId: hobby, tier: 1 },
      { userId: good, tier: 2 },
      { userId: best, tier: 1 },
      { userId: best, tier: 3 },
      { userId: viewerId, tier: 3 },
      { userId: hobby, tier: 1 },
    ],
  };
  for (let i = 0; i < 4; i++) expect((await api.claim(batch)).ids).toEqual([best]);
  expect((await api.claim({ ...batch, limit: 10 })).ids).toEqual([best, good, hobby, other]);
  expect((await api.claim(request([busy, viewerId, busy]))).ids).toEqual([]);
  const first = randomUUID(),
    next = randomUUID();
  const pair = { ...request([first, next]), limit: 1 };
  expect((await api.claim(pair)).ids).toEqual([first]);
  expect((await api.claim(pair)).ids).toEqual([next]);
  expect((await api.claim({ ...pair, eventId: randomUUID() })).ids).toEqual([first]);
});

check(
  "300 位同等合格成员分别刷十张，本批不重，所有人至少露面一次",
  async () => {
    const { api, contact } = setup();
    const users = Array.from({ length: 300 }, () => randomUUID());
    const counts = new Map<string, number>(users.map((id) => [id, 0]));
    const batch = request(users);
    for (const viewer of users) {
      const { ids, unavailable } = await api.claim({ ...batch, viewerId: viewer });
      expect(unavailable).toBe(false);
      expect(ids).toHaveLength(10);
      expect(new Set(ids).size).toBe(10);
      expect(ids).not.toContain(viewer);
      for (const id of ids) counts.set(id, counts.get(id)! + 1);
    }
    const all = [...counts.values()];
    expect(counts.size).toBe(300);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...all) - Math.min(...all)).toBeLessThanOrEqual(2);
    expect(contact.pendingIntroductions).toHaveBeenCalledTimes(300);
  },
  90_000,
);

check("按本人清掉偏好和跨场计数，不改同场别人的记录", async () => {
  const { api, other, prefix } = setup();
  const a = randomUUID(),
    b = randomUUID();
  const separate = randomUUID();
  for (const id of [a, b]) {
    await api.setPreferences(id, { quiet: false, maxIntrosToday: 2 }, at);
    await api.claim(request([id], "dialogue"));
    await api.claim({ ...request([id]), eventId: separate });
    await api.setPreferences(id, { quiet: true, maxIntrosToday: 2 }, at);
  }
  await api.erase(a, at);
  await other.erase(a, at);
  expect(await api.preferences(a, at)).toEqual({ quiet: false });
  expect(
    await redis.exists(
      [
        "quiet",
        "limit:2026-12-22",
        "index:2026-12-22",
        "day:2026-12-22",
        "window:2026-12-22T02",
        "discover:2026-12-22",
        "rotation:2026-12-22:" + separate,
      ].map((key) => prefix + ":" + key + ":" + a),
    ),
  ).toBe(0);
  expect(await api.preferences(b, at)).toEqual({ quiet: true, maxIntrosToday: 2 });
  expect((await other.claim(request([a, b], "dialogue"))).ids).toEqual([a]);
});

check("本人今日上限零立即阻止，清除设置后恢复。计数损坏时不默认为零", async () => {
  const { api, other, prefix } = setup();
  const id = randomUUID();
  await api.setPreferences(id, { quiet: false, maxIntrosToday: 0 }, at);
  expect((await other.claim(request([id]))).ids).toEqual([]);
  await other.setPreferences(id, { quiet: false }, at);
  expect((await api.claim(request([id]))).ids).toEqual([id]);
  await redis.set(prefix + ":limit:2026-12-22:" + id, "broken", { EX: 60 });
  expect(await api.claim(request([id]))).toEqual({ ids: [], unavailable: true });
  await expect(other.preferences(id, at)).rejects.toMatchObject({ code: "unavailable" });
});

check("同档分数优先，原子占位只给实际返回的人计数", async () => {
  const { api } = setup();
  const lower = randomUUID(),
    higher = randomUUID();
  const query = {
    ...request([], "team"),
    limit: 1,
    candidates: [
      { userId: lower, tier: 2, score: 2 },
      { userId: higher, tier: 2, score: 4 },
    ],
  };
  expect((await api.claim(query)).ids).toEqual([higher]);
  const ledger = api.dialogue(at);
  await ledger.load!([lower, higher]);
  expect([ledger.windowCount(lower), ledger.windowCount(higher)]).toEqual([0, 1]);
});
