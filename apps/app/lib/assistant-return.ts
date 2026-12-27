"use client";
import { Uuid } from "@jiaoji/schema";
import { eventPhase } from "@jiaoji/web-kit/lib/session";
import { inspectAssistant, type AssistantScope } from "./assistant-session";

// 只在发起这一跳的标签保存场次。跳转的地址由本地固定，不接受任意回跳 URL。
const key = "jiaoji-assistant-profile-return";

export function beginProfile({ userId, eventId, purpose }: AssistantScope) {
  try {
    sessionStorage.removeItem(key);
    if (purpose === "people" && Uuid.safeParse(userId).success && Uuid.safeParse(eventId).success)
      sessionStorage.setItem(key, JSON.stringify({ userId, eventId }));
  } catch {
    // 存储不可用时，发布后回到活动列表。
  }
}

export async function returnAfterPublish(userId?: string) {
  try {
    const value = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const target = JSON.parse(value ?? "null") as { userId?: unknown; eventId?: unknown } | null;
    const eventId = Uuid.safeParse(target?.eventId).data;
    if (!userId || target?.userId !== userId || !eventId) return "/events";
    const current = await inspectAssistant("people", AbortSignal.timeout(15_000), eventId);
    if (
      current.state === "ready" &&
      current.scope.userId === userId &&
      eventPhase(current.event) !== "ended"
    )
      return "/find?event=" + current.scope.eventId;
  } catch {
    // 登录或本场状态无法核实时不恢复找人入口。
  }
  return "/events";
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
