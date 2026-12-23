"use client";

/**
 * 当前登录用户和他的活动。产品页（进场、对话、找人、活动）共用。
 * 接口见 services/identity/src/auth（任务 11）和 services/event/src（任务 30），同源请求，登录态走 Cookie。
 */
import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure, loginUrl } from "@/src/modules/event/api";

export type Account = {
  id: string;
  handle: string;
  display_name: string;
  age_band: "under14" | "14to17" | "adult" | "unknown";
  status: string;
};

export type Session =
  | { state: "loading" }
  | { state: "anonymous" }
  | { state: "error"; message: string }
  | { state: "signed-in"; account: Account; events: MyEvents };

export function useSession() {
  const [session, setSession] = useState<Session>({ state: "loading" });

  const load = useCallback(async () => {
    try {
      const account = await api<Account>("/account/me");
      const events = await api<MyEvents>("/events").catch(() => ({ organized: [], joined: [] }));
      setSession({ state: "signed-in", account, events });
    } catch (error) {
      if (error instanceof ApiFailure && error.code === "unauthorized")
        setSession({ state: "anonymous" });
      else
        setSession({ state: "error", message: error instanceof Error ? error.message : "出错了" });
    }
  }, []);

  useEffect(() => {
    void load();
    // 个人主页改了昵称之类，侧栏马上跟着变
    window.addEventListener("jiaoji-account", load);
    return () => window.removeEventListener("jiaoji-account", load);
  }, [load]);

  return { session, reload: load };
}

export type Phase = "upcoming" | "live" | "ended";

/** 没填结束时间的活动，开始后过一天算结束 */
const DEFAULT_LENGTH = 24 * 3600 * 1000;

/** 活动处在哪个阶段。结束了的活动画像还在，但不再是“当前活动”，找人也关闭 */
export function eventPhase(event: EventSummary, now = Date.now()): Phase {
  const start = event.starts_at ? Date.parse(event.starts_at) : NaN;
  const end = event.ends_at ? Date.parse(event.ends_at) : NaN;
  const finish = !isNaN(end) ? end : !isNaN(start) ? start + DEFAULT_LENGTH : Infinity;
  if (finish < now) return "ended";
  return !isNaN(start) && start <= now ? "live" : "upcoming";
}

/** 我现在算在里面的活动：已发布，并且是主办方或已经入场的成员（待审批的不算） */
export function activeEvents(events: MyEvents): EventSummary[] {
  return [...events.joined, ...events.organized].filter(
    (e) => e.status === "published" && (e.state === "active" || e.role === "organizer"),
  );
}

/** 侧栏、进场页和登录后分流用的“当前活动”：正在进行的优先，其次最近要开始的。已结束的不算 */
export function currentEvent(events: MyEvents): EventSummary | null {
  const now = Date.now();
  const open = activeEvents(events).filter((e) => eventPhase(e, now) !== "ended");
  const live = open.find((e) => eventPhase(e, now) === "live");
  if (live) return live;
  const time = (value: string | null) => (value ? Date.parse(value) : Infinity);
  return open.sort((a, b) => time(a.starts_at) - time(b.starts_at))[0] ?? null;
}

/**
 * 找人用的活动：当前活动优先；活动都结束了就用最近结束的那场。
 * 活动像一个群组：结束之后不能再加入，但成员照样可以用本场的推荐、在广场发帖。
 */
export function findableEvent(events: MyEvents): EventSummary | null {
  const current = currentEvent(events);
  if (current) return current;
  const time = (e: EventSummary) => Date.parse(e.ends_at ?? e.starts_at ?? "") || 0;
  return [...activeEvents(events)].sort((a, b) => time(b) - time(a))[0] ?? null;
}

export function isLive(event: EventSummary) {
  return eventPhase(event) === "live";
}

/**
 * 登录后去哪（/go 用）：
 * - 有当前活动：有画像去活动首页（主办方去管理页），没有画像去对话里做画像；
 * - 没有当前活动：从没参加过任何活动的人是第一次来，去进场页（里面有邀请码一步）；
 *   其余（活动都结束了，或只有草稿）去活动列表，那里有创建入口。
 */
export function landingFor(events: MyEvents, hasProfile: boolean): string {
  const current = currentEvent(events);
  if (current) {
    if (!hasProfile) return "/chat";
    return current.role === "organizer" ? `/organizer/${current.id}` : `/e/${current.code}`;
  }
  const everJoined = events.joined.length + events.organized.length > 0;
  return everJoined || hasProfile ? "/events" : "/start";
}

export async function logout() {
  await api("/auth/logout", "POST").catch(() => null);
  window.location.assign("/");
}

/** 去登录，回来时落到 returnTo（默认当前页） */
export function goLogin(returnTo?: string) {
  window.location.assign(
    loginUrl(returnTo ?? `${window.location.pathname}${window.location.search}`),
  );
}

// ---- 画像状态（占位）----
// 画像服务还没做，“有没有画像”先记在本机：在对话里点了发布就记下这个账号。
// 服务做好后换成读接口，调用的地方不用改。
const DONE_KEY = "jiaoji-profile-done";

export function markProfileDone(accountId: string) {
  try {
    const ids = new Set<string>(JSON.parse(localStorage.getItem(DONE_KEY) ?? "[]"));
    ids.add(accountId);
    localStorage.setItem(DONE_KEY, JSON.stringify([...ids]));
  } catch {
    // 写不进去（无痕模式）也不影响当前页面
  }
}

export function hasProfile(accountId: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(DONE_KEY) ?? "[]") as string[]).includes(accountId);
  } catch {
    return false;
  }
}
