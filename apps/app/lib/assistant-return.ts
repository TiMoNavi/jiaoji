"use client";
import { BLOCKS, canUsePublishedProfile, Uuid, type MemberHome } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { eventPhase, landingFor } from "@jiaoji/web-kit/lib/session";
import { inspectAssistant, type AssistantScope } from "./assistant-session";

const key = "jiaoji-assistant-profile-return";
type Target = { userId: string; eventId: string; path?: string };

function remember(target?: Target) {
  try {
    sessionStorage.removeItem(key);
    if (target && Uuid.safeParse(target.userId).success && Uuid.safeParse(target.eventId).success)
      sessionStorage.setItem(key, JSON.stringify(target));
  } catch {
    // 禁用浏览器存储时，沿用发布成功页。
  }
}

export function beginProfile({ userId, eventId }: AssistantScope) {
  remember({ userId, eventId });
}

function destination(search: string, eventId: string) {
  const safe = landingFor("/chat" + search);
  const url = new URL(safe, "https://local.invalid");
  const query = url.searchParams;
  if (url.pathname !== "/chat" || query.get("from") !== "find" || query.get("event") !== eventId)
    return;
  const via = query.get("via");
  if (via === "talk" || !via) return "/find?event=" + eventId;
  query.delete("from");
  return landingFor("/discover?" + query);
}

export function rememberProfileReturn(userId: string, eventId: string) {
  const { pathname, search } = window.location;
  if (pathname !== "/chat") return;
  const query = new URLSearchParams(search);
  // 原入口在跳转前已记下本人和当前场，不可用后来自动选择的活动覆盖。
  if (query.get("from") === "find" && !query.has("event")) return;
  const path = destination(search, eventId);
  remember(path ? { userId, eventId, path } : undefined);
}

function readTarget(userId: string | undefined) {
  const value = sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  const data = JSON.parse(value ?? "null") as Partial<Target> | null;
  const eventId = Uuid.safeParse(data?.eventId).data;
  if (!userId || data?.userId !== userId || !eventId) return;
  const path = data.path;
  if (path === undefined) return { eventId, path: "/find?event=" + eventId, legacy: true };
  if (typeof path !== "string" || path !== landingFor(path)) return;
  const url = new URL(path, "https://local.invalid");
  if (!["/discover", "/find"].includes(url.pathname) || url.searchParams.get("event") !== eventId)
    return;
  return { eventId, path, legacy: false };
}

function stillAvailable(home: MemberHome, target: string) {
  if (!home.profile || !home.recommend || !canUsePublishedProfile(home)) return false;
  const url = new URL(target, "https://local.invalid");
  if (url.pathname === "/discover" && url.searchParams.get("via") === "history")
    return home.recommend.state === "history";
  if (home.ended || home.recommend.state !== "available") return false;
  if (url.pathname === "/find") return canAsk(home);
  const via = url.searchParams.get("via");
  if (!via || via === "discover" || via === "talk") return true;
  const providers = BLOCKS.filter((block) => block.recommendation.includes(via));
  if (!providers.length) return false;
  const requested = url.searchParams.get("activity")?.toLowerCase();
  return home.slots.some(({ kind, status, activity, instance_id }) => {
    const id = instance_id ?? activity?.activity_id;
    if (requested && (id || home.entrances || home.secondary) && requested !== id?.toLowerCase())
      return false;
    if (
      activity &&
      (activity.kind !== kind ||
        activity.status !== status ||
        id?.toLowerCase() !== activity.activity_id.toLowerCase())
    )
      return false;
    return (
      providers.some((block) => block.kind === kind) && ["available", "completed"].includes(status)
    );
  });
}

function canAsk(home: MemberHome & { assistants?: { people: boolean } | null }) {
  return home.assistants === undefined
    ? home.recommend.via === "talk"
    : home.assistants?.people === true;
}

export async function returnAfterPublish(userId?: string) {
  try {
    const target = readTarget(userId);
    if (!target) return "/events";
    const { eventId, path, legacy } = target;
    const signal = AbortSignal.timeout(15_000);
    const current = await inspectAssistant("people", signal, eventId);
    if (current.state !== "ready" || current.scope.userId !== userId) return "/events";
    if (legacy) return eventPhase(current.event) !== "ended" ? path : "/events";
    const home = await api<MemberHome>(`/events/${eventId}/home`, "GET", undefined, signal);
    if (home?.event_id !== eventId) return "/events";
    if (stillAvailable(home, path)) return path;
    const code = current.event.code;
    return code ? landingFor("/e/" + code) : "/events";
  } catch {
    // 身份、活动或来源无法复核时，不能直接恢复上次的推荐。
    return "/events";
  }
}

export function finishHandoff(userId: string | undefined) {
  const { pathname, search, href } = window.location;
  const from = new URLSearchParams(search).getAll("from");
  if (pathname !== "/chat" || from.length !== 1 || from[0] !== "find") return false;
  void returnAfterPublish(userId).then((path) => {
    if (window.location.href === href) window.location.replace(path);
  });
  return true;
}
