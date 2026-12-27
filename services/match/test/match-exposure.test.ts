import { randomUUID } from "node:crypto";
import { redisExposure, DEFAULT_EXPOSURE } from "@jiaoji/match";
import { createClient } from "redis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_REDIS_URL;

describe.skipIf(!url)("共用的曝光账本", () => {
  const redis = createClient({ url });
  const prefix = `test:exposure:${randomUUID()}`;
  const at = Date.parse("2026-12-22T03:20:00Z");
  const contact = {
    async pendingIntroductions({ user_ids }: { user_ids: string[] }) {
      return { items: user_ids.map((user_id) => ({ user_id, count: 0 })) };
    },
  };
  const book = () => redisExposure(redis, DEFAULT_EXPOSURE, prefix, contact)(at);

  beforeAll(async () => {
    await redis.connect();
  });
  afterAll(async () => {
    await redis.quit();
  });

  it("两个实例同时记同一个人，不会超过时间窗上限", async () => {
    const user = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => book().recordExposure([user], at)),
    );
    const accepted = results.filter((ids) => ids && ids.length === 1);
    expect(accepted).toHaveLength(DEFAULT_EXPOSURE.windowCap);
  });

  it("别的实例记的数，这边读得到；到了下一个整点窗口清零、当天保留", async () => {
    const user = randomUUID();
    await book().recordExposure([user], at);
    const other = book();
    await other.load!([user]);
    expect([other.windowCount(user), other.dayCount(user)]).toEqual([1, 1]);
    const later = redisExposure(redis, DEFAULT_EXPOSURE, prefix, contact)(at + 60 * 60 * 1000);
    await later.load!([user]);
    expect([later.windowCount(user), later.dayCount(user)]).toEqual([0, 1]);
  });
});
