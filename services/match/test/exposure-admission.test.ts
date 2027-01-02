import { randomUUID } from "node:crypto";
import { createApp } from "@jiaoji/server";
import { describe, expect, it, vi } from "vitest";
import {
  createExposureLimits,
  redisExposure,
  type ExposureRedis,
  type PendingSource,
} from "../src/exposure-redis";
import { createExposureModule } from "../src/exposure/routes";
import { decideExposure } from "../src/exposure";

const origin = "https://test.invalid";
const at = Date.parse("2027-02-19T09:00:00Z");
const viewerId = randomUUID(),
  eventId = randomUUID(),
  userId = randomUUID();
const row = { userId, tier: 2 };
const query = { at, viewerId, eventId, surface: "discover" as const, candidates: [row], limit: 1 };
const clear: PendingSource = {
  async pendingIntroductions({ user_ids }) {
    return { items: user_ids.map((user_id) => ({ user_id, count: 0 })) };
  },
};
const fake = () => ({
  mGet: vi.fn(async (keys: string[]) => keys.map(() => null)),
  eval: vi.fn(async (_code: string, options: { keys: string[] }) =>
    options.keys.length === 2 ? 1 : [0],
  ),
});

describe("积压未知时拒绝本批新增人物", () => {
  for (const mode of ["timeout", "missing", "extra", "duplicate", "bad"]) {
    it(mode, async () => {
      const redis = fake();
      const source: PendingSource = {
        async pendingIntroductions() {
          if (mode === "timeout") throw Error("offline");
          if (mode === "missing") return { items: [] };
          const person = { user_id: userId, count: 0 };
          if (mode === "duplicate") return { items: [person, person] };
          if (mode === "extra") return { items: [person, { user_id: viewerId, count: 1 }] };
          return { items: [{ ...person, count: -1 }] };
        },
      };
      const api = createExposureLimits(redis, source);
      expect(await api.claim(query)).toEqual({ ids: [], unavailable: true });
      const ledger = api.dialogue(at);
      await ledger.load!([userId]);
      expect(decideExposure(userId, ledger)).toBe("pending_requests");
      expect(await ledger.recordExposure([userId], at)).toEqual([]);
      expect(redis.eval).not.toHaveBeenCalled();
    });
  }
});

it("旧对话入口批量查看真实积压，保存展示时再查一次，未知的人不能通过", async () => {
  const count = new Map<string, number>();
  const contact = vi.fn<PendingSource["pendingIntroductions"]>(async ({ user_ids }) => ({
    items: user_ids.map((user_id) => ({ user_id, count: count.get(user_id) ?? 0 })),
  }));
  const redis = fake();
  const api = createExposureLimits(redis, { pendingIntroductions: contact });
  const ids = Array.from({ length: 501 }, () => randomUUID());
  const ledger = api.dialogue(at);
  await ledger.load!([...ids, ids[0]!]);
  expect(contact.mock.calls.map(([body]) => body.user_ids.length)).toEqual([500, 1]);
  expect(decideExposure(ids[0]!, ledger)).toBeUndefined();
  expect(decideExposure(userId, ledger)).toBe("pending_requests");
  count.set(ids[0]!, 20);
  expect(await ledger.recordExposure([ids[0]!], at)).toEqual([]);
  expect(contact).toHaveBeenCalledTimes(3);
  expect(redis.eval).not.toHaveBeenCalled();
});

it("零分候选也要复核积压和预留曝光，不能因没有共同用词被删除", async () => {
  const redis = fake();
  const pending = vi.fn(clear.pendingIntroductions);
  const api = createExposureLimits(redis, { pendingIntroductions: pending });
  const candidates = [{ userId, tier: 0 }];
  expect(await api.claim({ ...query, candidates })).toEqual({ ids: [userId], unavailable: false });
  expect(pending).toHaveBeenCalledWith({ user_ids: [userId] });
  expect(redis.eval).toHaveBeenCalledTimes(1);
});

it("不凭空补人，不查询本人或禁入对象，Redis 故障不返回上次的许可", async () => {
  const redis: ExposureRedis = {
    async mGet() {
      throw Error("offline");
    },
    async eval() {
      throw Error("offline");
    },
  };
  const pending = vi.fn(clear.pendingIntroductions);
  const api = createExposureLimits(redis, { pendingIntroductions: pending });
  const blocked = [
    { userId: viewerId, tier: 3 },
    { userId, tier: -1 },
  ];
  expect(await api.claim({ ...query, candidates: blocked })).toEqual({
    ids: [],
    unavailable: false,
  });
  expect(pending).not.toHaveBeenCalled();
  expect(await api.claim(query)).toEqual({ ids: [], unavailable: true });
  const ledger = api.dialogue(at);
  await ledger.load!([userId]);
  expect(decideExposure(userId, ledger)).toBeDefined();
  expect(await ledger.recordExposure([userId], at)).toEqual([]);
  await expect(api.preferences(userId, at)).rejects.toMatchObject({ code: "unavailable" });
  await expect(api.setPreferences(userId, { quiet: true }, at)).rejects.toMatchObject({
    code: "unavailable",
  });
});

function request() {
  const redis = fake();
  const limits = createExposureLimits(redis, clear);
  const module = createExposureModule(
    limits,
    async (req) => req.headers.get("Cookie"),
    origin,
    () => at,
  );
  const { app } = createApp([module]);
  const send = (body?: unknown, who: string = viewerId, source = origin) =>
    app.request("/api/match/exposure", {
      method: body ? "PUT" : "GET",
      headers: { Cookie: who, Origin: source, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return { send, redis };
}

it("本人可看和设更低上限，不能跨站、越权、发送不完整或过宽配置", async () => {
  const { send, redis } = request();
  const body = { quiet: true, max_intros_today: 2 };
  expect((await send(undefined, "")).status).toBe(401);
  expect((await send(body, "")).status).toBe(401);
  expect((await send(body, viewerId, "https://elsewhere.invalid")).status).toBe(403);
  for (const bad of [
    { ...body, user_id: userId },
    { quiet: true },
    { ...body, quiet: "yes" },
    ...[-1, 1.5, 13].map((max_intros_today) => ({ ...body, max_intros_today })),
  ]) {
    expect((await send(bad)).status).toBe(422);
  }
  expect(redis.eval).not.toHaveBeenCalled();
  const response = await send();
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ quiet: false, max_intros_today: null, time_zone: "UTC" });
  const result = await send(body);
  expect(await result.json()).toEqual({ ...body, time_zone: "UTC" });
  expect(JSON.stringify(redis.eval.mock.calls)).toContain(viewerId);
  expect(JSON.stringify(redis.eval.mock.calls)).not.toContain(userId);
});

it("积压来源缺失或没有响应都不能默认按零放开", async () => {
  const redis = fake();
  const legacy = redisExposure(redis)(at);
  await legacy.load!([userId]);
  expect(decideExposure(userId, legacy)).toBe("pending_requests");
  expect(await legacy.recordExposure([userId], at)).toEqual([]);
  vi.useFakeTimers();
  try {
    const source: PendingSource = { pendingIntroductions: () => new Promise(() => {}) };
    const blocked = createExposureLimits(redis, source).claim(query);
    await vi.advanceTimersByTimeAsync(6001);
    expect(await blocked).toEqual({ ids: [], unavailable: true });
    expect(redis.eval).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
