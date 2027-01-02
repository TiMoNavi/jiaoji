import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, beforeAll, expect, it } from "vitest";
import { promoteMatchTasks } from "../src/match";

const url = process.env.TEST_REDIS_URL;
const check = it.skipIf(!url);
let redis: Redis;
beforeAll(async () => {
  if (!url) return;
  redis = new Redis(url, { lazyConnect: true, commandTimeout: 2500, maxRetriesPerRequest: 1 });
  await redis.connect();
});
afterAll(() => redis?.disconnect());

check("只转到点的场次，两个 worker 不重复领，同一场已就绪时不改排队顺序", async () => {
  const scope = randomUUID();
  const base = `match:refresh:v1:${scope}`;
  const due = base + ":due";
  const ready = base + ":ready";
  const now = 65_000;
  const [early, later, waiting] = [randomUUID(), randomUUID(), randomUUID()] as const;
  try {
    await redis.zadd(due, now, early, now + 1, later, now, waiting);
    await redis.zadd(ready, now - 5, waiting);
    const step = () => promoteMatchTasks(redis, now, scope);
    const counts = await Promise.all([step(), step()]);
    expect(counts.reduce((x, y) => x + y)).toBe(2);
    expect(await redis.zrange(due, 0, -1)).toEqual([later]);
    expect(await redis.zrange(ready, 0, -1)).toEqual([waiting, early]);
    expect(await redis.zscore(ready, waiting)).toBe(String(now - 5));
    expect(await redis.pttl(ready)).toBeGreaterThan(0);
    expect(await step()).toBe(0);
    expect(await promoteMatchTasks(redis, now + 1, scope)).toBe(1);
  } finally {
    await redis.del(due, ready);
  }
});

check("工作进程每次最多搬 64 场，恢复后续转剩余任务", async () => {
  const scope = randomUUID();
  const base = `match:refresh:v1:${scope}`;
  const events = Array.from({ length: 300 }, () => randomUUID());
  try {
    await redis.zadd(base + ":due", ...events.flatMap((id) => ["40", id]));
    const counts = [];
    for (let i = 0; i < 6; i++) counts.push(await promoteMatchTasks(redis, 40, scope));
    expect(counts).toEqual([64, 64, 64, 64, 44, 0]);
    expect(await redis.zcard(base + ":ready")).toBe(300);
  } finally {
    await redis.del(base + ":due", base + ":ready");
  }
});
