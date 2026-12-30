import { createHash, randomUUID } from "node:crypto";
import { AppError } from "@jiaoji/server";
import type { DraftOptions, DraftTask } from "./types";

const acquire = `
if redis.call("EXISTS", KEYS[1]) ~= 0 then return -1 end
local count = tonumber(redis.call("GET", KEYS[2]) or "0")
if count >= tonumber(ARGV[2]) then return 0 end
redis.call("SET", KEYS[1], ARGV[1], "EX", 25)
redis.call("INCR", KEYS[2])
redis.call("EXPIRE", KEYS[2], 86400)
return 1
`;
const release = `
if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) end
return 0
`;

function dailyLimit(value: string | undefined, fallback: number) {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

type Budget = Pick<DraftTask<unknown>, "dailyLimit" | "defaultLimit" | "fallback"> & {
  kind: DraftTask<unknown>["kind"] | "creation";
};

/** 上海自然日。每次发出前原子预扣，重写也单独计次，超时、取消和失败都不返还。 */
export async function reserve(redis: DraftOptions["redis"], id: string, task: Budget) {
  const token = randomUUID();
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const key = createHash("sha256")
    .update(task.kind + ":" + id.toLowerCase())
    .digest("hex");
  const prefix = "jiaoji:drafts:{" + key + "}:";
  const lock = prefix + "running";
  const limit = dailyLimit(task.dailyLimit, task.defaultLimit);
  const result = await redis.eval(acquire, {
    keys: [lock, prefix + day],
    arguments: [token, String(limit)],
  });
  if (result !== 1) {
    const message = result === -1 ? "正在起草，请稍候。" : "今天的起草次数已用完。";
    throw new AppError("rate_limited", message + task.fallback);
  }
  return async () => {
    // 即使连接中断，锁也会自动过期。不能清掉下一次请求的锁。
    await redis.eval(release, { keys: [lock], arguments: [token] }).catch(() => undefined);
  };
}
