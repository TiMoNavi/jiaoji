import { log, runLoop } from "@jiaoji/service-kit";
import { Redis } from "ioredis";

// match 持有每场的查看者队列与短租约。worker 只搬到期的活动编号，
// 搬移和出队同一条原子命令，进程在任一步中断都不会留下半次交接。
const promote = `
local events = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, 64)
for _, event in ipairs(events) do
  redis.call('ZADD', KEYS[2], 'NX', ARGV[1], event)
  redis.call('ZREM', KEYS[1], event)
end
if #events > 0 then redis.call('PEXPIRE', KEYS[2], 7200000) end
return #events
`;

export async function promoteMatchTasks(redis: Redis, at = Date.now(), scope?: string) {
  const base = scope ? `match:refresh:v1:${scope}` : "match:refresh:v1";
  const result = await redis.eval(promote, 2, base + ":due", base + ":ready", at);
  return Number(result);
}

export function startMatchRefresh() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("缺少 REDIS_URL");
  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2500,
    enableOfflineQueue: false,
  });
  redis.on("error", () => log("warn", "推荐调度暂时无法连接 Redis，稍后重试"));
  const stop = runLoop("派发推荐预计算", async () => {
    if (redis.status !== "ready") return 0;
    return promoteMatchTasks(redis);
  });
  return async () => {
    await stop();
    redis.disconnect();
  };
}
