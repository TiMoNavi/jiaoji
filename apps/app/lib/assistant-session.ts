"use client";

import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { api, ApiFailure, replayConversation, sendTurn } from "@jiaoji/api-client";
import {
  Uuid,
  type MyEvents,
  type MyHome,
  type EventSummary,
  type MemberHome,
} from "@jiaoji/schema";
import { activeEvents, eventPhase, findableEvent } from "@jiaoji/web-kit/lib/session";
import { listThreads } from "@jiaoji/web-kit/lib/threads";
import { readReply } from "./assistant-reply";
import type { Entry } from "./agent";

export type Purpose = "people" | "activity";
export type AssistantScope = { userId: string; eventId: string; purpose: Purpose };
export type Transcript = { conversationId: string; entries: Entry[]; round: number };
export type EntryCheck =
  | { state: "locked"; scope: AssistantScope }
  | { state: "missing" }
  | { state: "ready"; scope: AssistantScope; event: EventSummary; home?: MemberHome };

const pointer = (scope: AssistantScope) =>
  `jiaoji-assistant:${scope.userId}:${scope.eventId}:${scope.purpose}`;

function stored(scope: AssistantScope) {
  try {
    const value = localStorage.getItem(pointer(scope));
    return Uuid.safeParse(value).data ?? null;
  } catch {
    return null;
  }
}

// 本机只留当前账号、活动、入口下的编号。可见性由每次打开时的服务端决定。
export function remember(scope: AssistantScope, id: string | null) {
  try {
    if (id) localStorage.setItem(pointer(scope), id);
    else localStorage.removeItem(pointer(scope));
  } catch {
    // 浏览器禁用存储时只保留本次打开的对话。
  }
}

export async function inspectAssistant(
  purpose: Purpose,
  signal: AbortSignal,
  expected?: string,
): Promise<EntryCheck> {
  const person = purpose === "people";
  const home = await api<Pick<MyHome, "id" | "profile_published_at">>(
    person ? "/me" : "/account/me",
    "GET",
    undefined,
    signal,
  );
  if (!home?.id) throw new ApiFailure("unauthorized", "请先登录");
  listThreads(home.id);
  const activities = await api<MyEvents>("/events", "GET", undefined, signal);
  const event =
    expected === undefined
      ? findableEvent(activities)
      : activeEvents(activities).find((row) => row.id === expected);
  if (!event?.id || (expected !== undefined && expected !== event.id)) return { state: "missing" };
  const scope = { userId: home.id, eventId: event.id, purpose };
  if (
    person &&
    (!home.profile_published_at || !Number.isFinite(Date.parse(home.profile_published_at)))
  )
    return eventPhase(event) === "ended" ? { state: "missing" } : { state: "locked", scope };
  return { state: "ready", scope, event };
}

type Access = { user_id: string; event_id: string; module: Purpose; reviewable: boolean };

function invalid(): never {
  throw new ApiFailure("forbidden", "这段对话的权限已变化，请重新打开助手");
}

export async function verifyAccess(scope: AssistantScope, id: string, signal: AbortSignal) {
  const access = await api<Access>(
    "/conversations/" + encodeURIComponent(id) + "/access",
    "GET",
    undefined,
    signal,
  );
  signal.throwIfAborted();
  if (
    !access ||
    access.user_id !== scope.userId ||
    access.event_id !== scope.eventId ||
    access.module !== scope.purpose ||
    access.reviewable !== true
  )
    invalid();
}

export function blankThread(): Transcript {
  return { conversationId: newRequestId(), entries: [], round: 0 };
}

export async function restore(scope: AssistantScope, signal: AbortSignal): Promise<Transcript> {
  const id = stored(scope);
  if (!id) return blankThread();
  await verifyAccess(scope, id, signal);
  const response = await replayConversation(id, signal);
  const replay = await readReply(
    scope.purpose,
    response,
    { conversationId: id, entries: [], round: 0 },
    signal,
  );
  await verifyAccess(scope, id, signal);
  return replay.entries.length ? replay : blankThread();
}

export async function ask(
  scope: AssistantScope,
  thread: Transcript,
  text: string,
  signal: AbortSignal,
) {
  const timed = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const now = await inspectAssistant(scope.purpose, timed, scope.eventId);
  if (
    now.state !== "ready" ||
    pointer(now.scope) !== pointer(scope) ||
    eventPhase(now.event) === "ended"
  )
    invalid();
  const { conversationId: id } = thread;
  if (thread.entries.length) await verifyAccess(scope, id, timed);
  timed.throwIfAborted();
  const turn = AbortSignal.any([signal, AbortSignal.timeout(270_000)]);
  const response = await sendTurn(id, text, scope.purpose, turn, scope.eventId);
  const updated = await readReply(scope.purpose, response, thread, turn, text);
  await verifyAccess(scope, id, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
  remember(scope, id);
  return updated;
}
