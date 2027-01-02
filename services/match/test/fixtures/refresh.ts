import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, it, vi } from "vitest";
import { createMatchRefresh, type RefreshCompute } from "../../src/refresh";

const url = process.env.TEST_REDIS_URL;
export const check = it.skipIf(!url);
const scopes = new Set<string>();
let redis: Redis;

beforeAll(async () => {
  if (!url) return;
  redis = new Redis(url, { lazyConnect: true, commandTimeout: 2500, maxRetriesPerRequest: 1 });
  await redis.connect();
});
afterAll(() => redis?.disconnect());

async function keys(base: string) {
  const names: string[] = [];
  let cursor = "0";
  do {
    const page = await redis.scan(cursor, "MATCH", base + ":*", "COUNT", 200);
    names.push(...page[1]);
    cursor = page[0];
  } while (cursor !== "0");
  return names;
}

afterEach(async () => {
  for (const base of scopes) {
    const own = await keys(base);
    if (own.length > 0) await redis.del(...own);
  }
  scopes.clear();
});

export function sample(eventId: string, viewerId: string, userId: string, version = 1) {
  return {
    phaseId: "group",
    phaseVersion: version,
    candidates: [
      {
        userId,
        priority: 3,
        snapshot: {
          eventId,
          viewer: { user_id: viewerId, pub_no: 1, needs: [] },
          candidate: { user_id: userId, pub_no: version, needs: [{ id: randomUUID(), version }] },
          revision: "a".repeat(64),
        },
      },
    ],
  };
}

// 只模拟 worker 对两个有序集合的协议，匹配服务不引用 worker 实现。
async function dispatch(base: string, now: number) {
  const due = await redis.zrangebyscore(base + ":due", "-inf", now);
  for (const id of due) {
    await redis.zrem(base + ":due", id);
    await redis.zadd(base + ":ready", "NX", now, id);
  }
  return due;
}

export function room(timeoutMs?: number) {
  const event = randomUUID(),
    viewer = randomUUID(),
    candidate = randomUUID();
  const scope = randomUUID();
  const base = `match:refresh:v1:${scope}`;
  scopes.add(base);
  let now = Date.parse("2027-01-18T08:00:00Z");
  const clock = () => new Date(now);
  const compute = vi.fn<RefreshCompute>(async (e, v) => sample(e, v, candidate));
  const connect = () => createMatchRefresh(redis, compute, clock, { scope, timeoutMs });
  const cache = connect();
  const promote = () => dispatch(base, now);
  async function drain() {
    await promote();
    let count = 0;
    while ((await cache.poll()) > 0 && ++count <= 400) await promote();
    return count;
  }
  return {
    event,
    viewer,
    candidate,
    compute,
    cache,
    connect,
    promote,
    drain,
    redis,
    base,
    names: () => keys(base),
    advance: (ms: number) => {
      now += ms;
    },
  };
}
