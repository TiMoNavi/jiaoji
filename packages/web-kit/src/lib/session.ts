"use client";

/**
 * 当前登录用户和他的活动。产品页（进场、对话、找人、活动）共用。
 * 接口见 services/identity/src/auth（任务 11）和 services/event/src（任务 30），同源请求，登录态走 Cookie。
 */
import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { assistantEntry } from "./entry-path";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, loginUrl } from "@jiaoji/api-client";

export type Account = {
  id: string;
  handle: string;
  display_name: string;
  status: string;
};

export type Session =
  | { state: "loading" }
  | { state: "anonymous" }
  | { state: "error"; message: string }
  | { state: "signed-in"; account: Account; events: MyEvents };

// 侧栏与收件箱有各自的会话读取。只在所属浏览器文档中记住本页首次登录的身份。
const pageAccounts = new WeakMap<Document, string>();

export function matchesPageAccount(id: string) {
  if (typeof document === "undefined" || !id) return false;
  const owner = pageAccounts.get(document);
  return owner === undefined || owner === id;
}

function rememberPageAccount(id: string) {
  if (typeof document !== "undefined" && id && !pageAccounts.has(document))
    pageAccounts.set(document, id);
}

export function useSession() {
  const [session, setSession] = useState<Session>({ state: "loading" });

  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    try {
      const account = await api<Account>("/account/me", "GET", undefined, signal);
      if (controller.signal.aborted) return;
      rememberPageAccount(account.id);
      const events = await api<MyEvents>("/events", "GET", undefined, signal);
      if (controller.signal.aborted) return;
      setSession({ state: "signed-in", account, events });
    } catch (error) {
      if (controller.signal.aborted) return;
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
    return () => {
      pending.current?.abort();
      window.removeEventListener("jiaoji-account", load);
    };
  }, [load]);

  return { session, reload: load };
}

export type Phase = "upcoming" | "live" | "ended";

/** 没填结束时间的活动，开始后过一天算结束 */
const DEFAULT_LENGTH = 24 * 3600 * 1000;

/** 活动处在哪个阶段。结束了的活动画像还在，但不再是“当前活动”，找人也关闭 */
export function eventPhase(event: EventSummary, now = Date.now()): Phase {
  if (event.status === "cancelled") return "ended";
  if (event.status === "draft" || event.time_pending) return "upcoming";
  const start = event.starts_at ? Date.parse(event.starts_at) : NaN;
  const end = event.ends_at ? Date.parse(event.ends_at) : NaN;
  const finish = !isNaN(end) ? end : !isNaN(start) ? start + DEFAULT_LENGTH : Infinity;
  if (finish <= now) return "ended";
  return event.untimed || (!isNaN(start) && start <= now) ? "live" : "upcoming";
}

/** 我现在算在里面的活动：已发布，并且是主办方或已经入场的成员（待审批的不算） */
export function activeEvents(events: MyEvents): EventSummary[] {
  return [...events.joined, ...events.organized].filter(
    (e) => e.status === "published" && (e.state === "active" || e.role === "organizer"),
  );
}

/** 侧栏和对话用的“当前活动”：正在进行的优先，其次最近要开始的。已结束的不算 */
export function currentEvent(events: MyEvents): EventSummary | null {
  const now = Date.now();
  const open = activeEvents(events).filter((e) => eventPhase(e, now) !== "ended");
  const live = open.find((e) => eventPhase(e, now) === "live");
  if (live) return live;
  const time = (e: EventSummary) =>
    !e.time_pending && e.starts_at ? Date.parse(e.starts_at) : Infinity;
  return open.sort((a, b) => time(a) - time(b))[0] ?? null;
}

/**
 * 找人用的活动：当前活动优先；活动都结束了就用最近结束的那场。
 * 最近结束的场次只用来回看仍有权限的对话，不能继续提问或发起新介绍。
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

const INVITATION_CODE = /^[2-9A-HJKMNP-Z]{6,8}$/;
const ROSTER_KEY = /^[A-Za-z0-9_-]{1,80}$/;

function invitationPath(code: string, query: URLSearchParams, join: boolean) {
  const normalized = code.trim().toUpperCase();
  if (!INVITATION_CODE.test(normalized)) return "/events";
  const path = `/e/${normalized}`;
  const keys = query.getAll("roster");
  if (keys.length) {
    const [key] = keys;
    return keys.length === 1 && key && ROSTER_KEY.test(key) ? `${path}?roster=${key}` : path;
  }
  return join || query.get("join") === "1" ? `${path}?join=1` : path;
}

function keepQuery(url: URL, keys: string[]) {
  const query = new URLSearchParams();
  for (const key of keys) {
    const value = url.searchParams.get(key);
    if (value) query.set(key, value);
  }
  return query.size ? `${url.pathname}?${query}` : url.pathname;
}

function explicitPage(url: URL) {
  const assistant = assistantEntry(url);
  if (assistant) return assistant;
  const { pathname, searchParams } = url;
  if (pathname === "/start" && searchParams.get("edit") === "1") return "/start?edit=1";
  if (pathname === "/checkin") return keepQuery(url, ["event", "activity", "t", "code"]);
  if (/^\/organizer\/[\w-]+\/checkin\/[\w-]+$/.test(pathname))
    return keepQuery(url, ["code"]) + (url.hash === "#desk" ? url.hash : "");
  if (pathname === "/organizer/new")
    return searchParams.get("chat") === "1" || searchParams.get("mode") === "chat"
      ? "/organizer/new/chat"
      : pathname;
  if (pathname === "/events" || /^\/organizer\/[\w-]+$/.test(pathname))
    return pathname + (/^#event-[\w-]{1,80}$/.test(url.hash) ? url.hash : "");
  if (/^\/(start|organizer\/new\/(form|chat)|p\/[^/]+)$/.test(pathname)) return pathname;
  return "/events";
}

/** 登录、注册只恢复用户选定的入口。是否能进场由该场邀请页按本次会话核对。 */
export function landingFor(requested?: string | null, enteredCode?: string): string {
  const path = requested || "/go";
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\r\n\t]/.test(path)) return "/events";
  const url = new URL(path, "https://local.invalid");
  const { pathname, searchParams } = url;
  const invite = pathname.match(/^\/e\/([^/]+)\/?$/)?.[1];
  if (invite) return invitationPath(invite, searchParams, false);
  if ((pathname === "/start" || pathname === "/go") && searchParams.has("code")) {
    const codes = searchParams.getAll("code");
    return codes.length === 1 ? invitationPath(codes[0]!, searchParams, true) : "/events";
  }
  if (enteredCode?.trim()) return invitationPath(enteredCode, new URLSearchParams(), true);
  return explicitPage(url);
}

export { LOGOUT_SIGNAL, logout, useLogout } from "./logout";
export { eventDraftKey, clearOtherEventRosters } from "./event-draft-storage";

/** 去登录，回来时落到 returnTo（默认当前页） */
export function goLogin(returnTo?: string) {
  window.location.assign(
    loginUrl(
      landingFor(
        returnTo ?? `${window.location.pathname}${window.location.search}${window.location.hash}`,
      ),
    ),
  );
}

// 兼容旧版访谈的本机标记，不能作为活动或推荐的进入条件。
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
