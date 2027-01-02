import { randomUUID } from "node:crypto";
import { Uuid } from "@jiaoji/schema";
import type { Redis } from "ioredis";
import { emptySession } from "./service/sessions";
import { MatchError } from "./service/results";
import {
  account,
  binding,
  checked,
  encode,
  identify,
  type ScopedSession,
} from "./session-store/state";
import { load, mark, save, sweep } from "./session-store/scripts";

export type { ScopedSession } from "./session-store/state";

interface Version {
  id: string;
  stamp: string;
  observed: string;
  at: number;
  binding?: string;
}

const lifetime = 86_400_000;
const versions = new WeakMap<ScopedSession, Version>();
const stale = () => new MatchError("找人会话已变化或已失效，请重新进入");

async function bounded<T>(operation: Promise<T>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Redis 超时")), 2500);
      }),
    ]);
  } catch {
    throw new MatchError("找人会话暂时不可用，请稍后重试");
  } finally {
    clearTimeout(timer);
  }
}

function restore(text: string, event: string): ScopedSession {
  if (!text && !event) return emptySession();
  try {
    const state = checked(JSON.parse(text));
    if (state.eventId !== event) throw stale();
    return state;
  } catch {
    throw stale();
  }
}

async function read(redis: Redis, base: string, id: string) {
  const { key } = identify(id);
  const at = Date.now();
  const row = (await bounded(redis.eval(load, 1, base, key))) as [string, string, string, string];
  const [stamp, text, event, observed] = row;
  const state = restore(text, event);
  versions.set(state, { id: base + key, stamp, observed, at, binding: binding(state) });
  return state;
}

async function write(redis: Redis, base: string, id: string, state: ScopedSession) {
  const { viewer, key } = identify(id);
  const row = encode(viewer, state);
  const prior = versions.get(state);
  // 单独构造的新对象仅可首次写入，修改必须使用 get 读回的同一对象。
  const ticket = prior ?? versions.get(await read(redis, base, key))!;
  if (
    (!prior && ticket.stamp) ||
    ticket.id !== base + key ||
    (ticket.binding && ticket.binding !== row.binding) ||
    Date.now() - ticket.at >= lifetime
  )
    throw stale();
  const stamp = randomUUID();
  const args = [key, ticket.stamp, stamp, row.eventId, row.people, row.data, ticket.observed];
  const written = await bounded(redis.eval(save, 1, base, ...args));
  if (written !== 1) throw stale();
  versions.set(state, { ...ticket, stamp, binding: row.binding });
}

// 旧键无活动和候选索引，不能用无关对话的正文推断归属。新版永不读取它们。
// 只清本人的旧键，其余旧会话由原有的最后写入后 24 小时过期机制回收。
async function removeLegacy(redis: Redis, owner: string) {
  const prefix = "jiaoji:match:" + owner + ":";
  let cursor = "0";
  do {
    const [next, keys] = await bounded(
      redis.scan(cursor, "MATCH", prefix + "*", "COUNT", 200, "TYPE", "string"),
    );
    const owned = keys.filter(
      (key) => key.startsWith(prefix) && Uuid.safeParse(key.slice(prefix.length)).success,
    );
    if (owned.length > 0) await bounded(redis.del(...owned));
    cursor = next;
  } while (cursor !== "0");
}

export function createScopedSessions(redis: Redis, options: { scope?: string } = {}) {
  const scope = options.scope ? account(options.scope) + ":" : "";
  const base = "jiaoji:match:scoped:v1:" + scope;
  async function erase(kind: "event" | "user", id: string) {
    const subject = account(id);
    await bounded(redis.eval(mark, 1, base, kind, subject));
    let left: unknown;
    do {
      left = await bounded(redis.eval(sweep, 1, base, kind, subject));
    } while (Number(left) > 0);
    if (kind === "user") await removeLegacy(redis, subject);
  }
  return {
    get: (id: string) => read(redis, base, id),
    set: (id: string, state: ScopedSession) => write(redis, base, id, state),
    eraseUser: (id: string) => erase("user", id),
    eraseEvent: (id: string) => erase("event", id),
  };
}

export type ScopedSessions = ReturnType<typeof createScopedSessions>;
