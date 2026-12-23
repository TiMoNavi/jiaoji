/** 限频：内存版总是跑；Redis 版要 TEST_REDIS_URL（CI 里由服务容器提供）。 */
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, describe, expect, it } from "vitest";
import { memoryRateLimiter, redisRateLimiter, type RateLimiter } from "../src";

const url = process.env.TEST_REDIS_URL;
const rule = { limit: 3, windowMs: 1000 };

async function behaves(a: RateLimiter, b: RateLimiter) {
  const key = randomUUID();
  const at = Date.now();
  // 两个实例同时来 5 次，只放过 3 次
  const results = await Promise.all([0, 1, 2, 3, 4].map((i) => (i % 2 ? b : a).take(key, at)));
  expect(results.filter(Boolean)).toHaveLength(3);
  expect(await a.take(randomUUID(), at)).toBe(true);
  expect(await b.take(key, at + 999)).toBe(false);
  expect(await b.take(key, at + 1000)).toBe(true);
}

describe("限频", () => {
  it("进程内", async () => {
    const limiter = memoryRateLimiter(rule);
    await behaves(limiter, limiter);
  });

  describe.skipIf(!url)("Redis，两个实例共用上限", () => {
    const redis = url ? new Redis(url) : undefined;
    afterAll(() => redis?.disconnect());
    it("合计不超过上限", async () => {
      const name = `test-${randomUUID()}`;
      await behaves(redisRateLimiter(redis!, name, rule), redisRateLimiter(redis!, name, rule));
    });
  });
});
