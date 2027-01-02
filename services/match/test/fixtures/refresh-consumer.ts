import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { ACTIVITY_INTERNAL, InternalApi, SIGNUP_INTERNAL } from "@jiaoji/schema";
import type { Redis } from "ioredis";
import { vi } from "vitest";
import { createRefreshConsumer } from "../../src/refresh/consumer";
import type { MatchRefresh } from "../../src/refresh";

type Entry = [string, string[]];
type Signups = InternalApi<typeof SIGNUP_INTERNAL>;
type Activity = InternalApi<typeof ACTIVITY_INTERNAL>;

/** 在同一条虚构流上分别模拟首次读取、未确认接管及收到确认。去重使用测试库的真实事务。 */
function stream() {
  const fresh: Entry[] = [];
  const pending = new Map<string, Entry>();
  const xgroup = vi.fn(async () => "OK");
  const xack = vi.fn(async (_stream: string, _group: string, id: string) =>
    Number(pending.delete(id)),
  );
  const xautoclaim = vi.fn(async () => ["0-0", [...pending.values()]]);
  const redis = {
    xgroup,
    xack,
    xautoclaim,
    async xreadgroup() {
      const current = fresh.splice(0);
      for (const item of current) pending.set(item[0], item);
      return [["events", current]];
    },
    async xpending() {
      return [];
    },
  } as unknown as Redis;

  function send(topic: string, payload: object, id: string = randomUUID()) {
    const fields = ["id", id, "topic", topic, "key", "fixture", "payload", JSON.stringify(payload)];
    fresh.push([randomUUID(), fields]);
    return id;
  }
  return { send, redis, pending, xgroup, xack, xautoclaim };
}

export const seat = (event_id: string, state = "active") => ({
  event_id,
  state,
  role: "member" as const,
  duties: [],
  joined_at: null,
});

function fixtureSources() {
  const memberships = vi.fn<Signups["memberships"]>(async () => ({ items: [] }));
  const counts = vi.fn<Signups["counts"]>(async () => ({ items: [] }));
  const pool = vi.fn<Activity["pool"]>(async () => ({ ids: [] }));
  return { signups: { memberships, counts }, activities: { pool } };
}

export function refreshRoom(db: Db, timeoutMs?: number) {
  const events = stream();
  const sources = fixtureSources();
  const refresh = {
    profileChanged: vi.fn<MatchRefresh["profileChanged"]>(async () => {}),
    changed: vi.fn<MatchRefresh["changed"]>(async () => {}),
    attendance: vi.fn<MatchRefresh["attendance"]>(async () => {}),
  };
  const key = `refresh-test:${randomUUID()}`;
  const restart = () =>
    createRefreshConsumer(events.redis, refresh, sources, {
      db,
      stream: key,
      retryAfterMs: 0,
      instance: randomUUID(),
      timeoutMs,
    });
  return {
    ...events,
    ...refresh,
    ...sources.signups,
    ...sources.activities,
    restart,
    key,
    user: String(randomUUID()),
    event: String(randomUUID()),
    other: String(randomUUID()),
    ...restart(),
  };
}
