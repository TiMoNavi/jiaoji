import { AppError } from "@jiaoji/server";
import { SseEvent } from "@jiaoji/schema";
import type { SseEventInput } from "@jiaoji/schema";
import type { createClient } from "redis";
import type { Recorded, ReviewNote } from "./answers/chart-review";

export type Redis = ReturnType<typeof createClient>;
export type EventBody = SseEventInput extends infer E
  ? E extends SseEventInput
    ? Omit<E, "id">
    : never
  : never;

const ttl = 60 * 60;
const key = (id: string) => `jiaoji:agent:${id}`;

export const replayKeys = (id: string) => [key(id) + ":seq", key(id) + ":events"];
export const retiredKey = (id: string) => key(id) + ":retired";
export const delegationKey = (id: string) => "jiaoji:delegation:" + id;

const appendScript = `
if redis.call('EXISTS', KEYS[3])==1 then return 0 end
if ARGV[3]~='' and redis.call('GET', KEYS[4])~=ARGV[3] then return 0 end
local seq = redis.call('INCR', KEYS[1])
redis.call('XADD', KEYS[2], 'MAXLEN', 2048, seq .. '-0', 'event', ARGV[1])
redis.call('EXPIRE', KEYS[2], ARGV[2])
return seq
`;

export async function appendEvent(
  redis: Redis,
  conversationId: string,
  event: EventBody & ReviewNote,
  runId?: string,
) {
  const seq = Number(
    await redis.eval(appendScript, {
      keys: [...replayKeys(conversationId), retiredKey(conversationId), turnLock(conversationId)],
      arguments: [JSON.stringify(event), String(ttl), runId ?? ""],
    }),
  );
  if (!(seq > 0)) throw new AppError("forbidden", "本轮已失效，请重新打开对话");
  return seq;
}

export async function eventsAfter(
  redis: Redis,
  conversationId: string,
  id: number,
): Promise<Recorded[]> {
  const entries = await redis.xRange(`${key(conversationId)}:events`, `(${id}-0`, "+", {
    COUNT: 128,
  });
  return entries.map(({ id: entryId, message }) => {
    const raw = JSON.parse(message.event!);
    const event = SseEvent.parse({ ...raw, id: Number(entryId.split("-")[0]) });
    // 复核信息只给服务端，SSE 编码只会读取 data。缺少复核流程时正文仍为空。
    if (event.type === "tool.finished" && raw.missingPeople)
      return { ...event, missingPeople: raw.missingPeople };
    if (event.type !== "message.delta" || !raw.chartReply) return event;
    return { ...event, data: { ...event.data, delta: "" }, chartReply: raw.chartReply };
  });
}

export async function latestEventId(redis: Redis, conversationId: string) {
  return Number((await redis.get(`${key(conversationId)}:seq`)) ?? 0);
}

export const turnLock = (id: string) => `${key(id)}:lock`;

export async function releaseTurn(redis: Redis, id: string, runId: string) {
  await redis.eval(
    "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
    { keys: [turnLock(id)], arguments: [runId] },
  );
}
