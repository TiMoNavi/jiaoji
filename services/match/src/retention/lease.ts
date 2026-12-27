import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { bounded, unavailable } from "./types";

export const stateKey = (id: string) => "jiaoji:match:retention:" + id;

// 故障退出由租约过期恢复。过期的工作者不能改写另一个实例的处理结果。
const settle = `
if redis.call("GET",KEYS[1])~=ARGV[1] then return 0 end
if ARGV[2]=="" then redis.call("DEL",KEYS[1])
else redis.call("SET",KEYS[1],ARGV[2]) end
return 1
`;

export async function reserve(redis: Redis, id: string, end: number) {
  const key = stateKey(id);
  const lease = "work:" + randomUUID();
  const result = await bounded(redis.set(key, lease, "PX", 120_000, "NX"));
  if (result !== "OK") {
    const state = await bounded(redis.get(key));
    if (state === String(end) || state?.startsWith("work:")) return null;
    throw unavailable();
  }
  return async function finish(done: boolean) {
    const saved = await bounded(redis.eval(settle, 1, key, lease, done ? String(end) : ""));
    if (saved !== 1 && (done || saved !== 0)) throw unavailable();
  };
}
