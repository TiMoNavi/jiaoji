"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";
import { api, ApiFailure } from "@jiaoji/api-client";
import { matchCardText, PlanetPeople, planetPath, Uuid } from "@jiaoji/schema";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import type { AssistantScope } from "@/lib/assistant-session";
import { conversationDetail } from "@/lib/conversation-detail";

type Reader = Pick<AssistantScope, "eventId" | "userId">;
type Keys = Map<string, string>;
export type PlanetBatch = Reader & { keys: Keys };
type Saved = RefObject<PlanetBatch | undefined>;
type Roster = { data: PlanetPeople } | { error: string };

const changed = () => new ApiFailure("forbidden", "这批成员已变化，请重新打开星球。");

export function checkedRoster(raw: unknown, reader: Reader, prior?: Keys) {
  const result = PlanetPeople.safeParse(raw);
  if (!result.success || result.data.event_id !== reader.eventId) throw changed();
  const keys: Keys = new Map();
  const people = new Set<string>();
  for (const { id, recommendation_id: key, display_name: name } of result.data.items) {
    if (id === reader.userId || keys.has(key) || people.has(id)) throw changed();
    if (prior && prior.get(key) !== id) throw changed();
    if (!matchCardText(name) || hideContacts(name) !== name) throw changed();
    keys.set(key, id);
    people.add(id);
  }
  return { data: result.data, keys };
}

async function members(reader: Reader, signal: AbortSignal, prior?: Keys) {
  if (prior && (prior.size === 0 || prior.size > 24)) throw changed();
  const suffix = prior ? "?review=" + [...prior.keys()].join(",") : "";
  const timed = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const raw = await api<unknown>(planetPath(reader.eventId) + suffix, "GET", undefined, timed);
  const account = await api<{ id: string }>("/account/me", "GET", undefined, timed);
  timed.throwIfAborted();
  if (account?.id !== reader.userId) throw changed();
  return checkedRoster(raw, reader, prior);
}

function priorKeys(saved: Saved, reader: Reader) {
  const batch = saved.current;
  if (batch?.eventId === reader.eventId && batch.userId === reader.userId) return batch.keys;
}

// 仅在前台首次真正进入时申请一批曝光。切页后只留下同人、同场的推荐号和对应编号。
function watch(reader: Reader, saved: Saved, update: (next?: Roster) => void) {
  return reviewVisible({
    initialDelay: 1,
    read: (signal) => members(reader, signal, priorKeys(saved, reader)),
    accept({ data, keys }) {
      saved.current = keys.size ? { ...reader, keys } : undefined;
      update(data.paused ? { error: "暂时无法确认推荐设置，请稍后再试。" } : { data });
      return keys.size > 0;
    },
    conceal: () => update(),
    fail(error) {
      const retry = "暂时无法确认本场成员，稍后可以再试。";
      update({
        error:
          error instanceof ApiFailure && error.code === "forbidden"
            ? "本场查看权限有变化，请重新进入活动。"
            : retry,
      });
    },
  });
}

export async function planetDetail(
  reader: Reader,
  conversation: string,
  id: string,
  key?: string,
  dialog?: AbortSignal,
) {
  if (!key || !Uuid.safeParse(key).success || !Uuid.safeParse(id).success) throw changed();
  const signal = dialog ?? AbortSignal.timeout(15_000);
  const checked = await members(reader, signal, new Map([[key, id]]));
  if (checked.keys.get(key) !== id) throw changed();
  return conversationDetail(id, reader.eventId, conversation, key, signal);
}

export function usePlanetRoster(
  { userId, eventId }: Reader,
  conversation: string,
  saved: Saved,
  enabled: boolean,
  leaving: boolean,
) {
  const [state, update] = useState<Roster>();
  const [expired, setExpired] = useState(false);
  const invalidate = useCallback(() => setExpired(true), []);
  useEffect(() => {
    if (leaving) return;
    if (!enabled || expired || document.hidden) {
      update(undefined);
      return;
    }
    return watch({ eventId, userId }, saved, update);
  }, [eventId, userId, enabled, saved, expired, leaving]);
  const load = useCallback(
    (id: string, key?: string, dialog?: AbortSignal) => {
      const reader = { userId, eventId };
      if (!key || priorKeys(saved, reader)?.get(key) !== id) throw changed();
      return planetDetail(reader, conversation, id, key, dialog);
    },
    [eventId, userId, conversation, saved],
  );
  const error = expired
    ? "这位成员暂时不可见，请重新打开星球。"
    : state && "error" in state
      ? state.error
      : undefined;
  const roster = !expired && state && "data" in state ? state.data : undefined;
  return { roster, error, load, invalidate };
}
