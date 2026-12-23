/**
 * 按人限频（滑动窗口）。计数放 Redis，服务多开几个实例时上限仍然是一个；
 * 没给 Redis 时记在进程内，只适合单实例和测试。
 */
import type { Redis } from "ioredis";

export interface RateLimiter {
  /** 还有名额就记一次并返回 true */
  take(key: string, now?: number): Promise<boolean>;
}

export interface RateLimit {
  limit: number;
  windowMs: number;
}

export function memoryRateLimiter({ limit, windowMs }: RateLimit): RateLimiter {
  const hits = new Map<string, number[]>();
  let sweptAt = 0;
  return {
    async take(key, now = Date.now()) {
      // 键来自访问者，过了窗口就扔掉，内存不随来过的人数增长
      if (now - sweptAt >= windowMs) {
        sweptAt = now;
        for (const [other, times] of hits) {
          if (times.every((at) => now - at >= windowMs)) hits.delete(other);
        }
      }
      const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
      const allowed = recent.length < limit;
      hits.set(key, allowed ? [...recent, now] : recent);
      return allowed;
    },
  };
}

/** 查数和记数在一段脚本里做完，并发请求不会一起挤过上限 */
const TAKE = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1] - ARGV[2])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1`;

export function redisRateLimiter(
  redis: Redis,
  name: string,
  { limit, windowMs }: RateLimit,
): RateLimiter {
  return {
    async take(key, now = Date.now()) {
      const member = `${now}-${Math.random().toString(36).slice(2)}`;
      const taken = await redis.eval(TAKE, 1, `rate:${name}:${key}`, now, windowMs, limit, member);
      return taken === 1;
    },
  };
}
