"use client";

import { api, discardThread } from "@jiaoji/api-client";
/**
 * 办活动和画像的对话历史。找人助手只允许服务端复核后回看，不保留本机正文和标题。
 *
 * 老的通用访谈和办活动保留原键名。带活动的访谈按账号与活动分开存正文、索引和当前对话。
 */
export type AgentModule = "profile" | "event" | "people";

export type ThreadMeta = {
  id: string;
  module: AgentModule;
  title: string;
  updatedAt: number;
  eventId?: string;
};
export type ThreadChange = {
  module: AgentModule;
  scope: string;
  eventId?: string;
  selected?: boolean;
};
type SavedThread = {
  conversationId: string;
  entries: { kind: string; text?: string }[];
  round: number;
};

/** 历史列表变了（侧栏监听） */
export const HISTORY_EVENT = "jiaoji-thread-index";
/** 某个模块正在聊的那段换了（对话页监听） */
export const OPEN_EVENT = "jiaoji-thread-open";

const MAX_THREADS = 24;
export const interviewStepKey = (scope: string, eventId?: string) =>
  `jiaoji-interview-step:${scope}:${eventId ?? "global"}`;
const scoped = (scope: string, eventId?: string) => (eventId ? scope + ":" + eventId : scope);
export const currentKey = (module: AgentModule, scope: string, eventId?: string) =>
  `jiaoji-agent:${module}:${scoped(scope, module === "profile" ? eventId : undefined)}`;
const blobKey = (id: string, scope: string, eventId?: string) =>
  "jiaoji-agent-thread:" + (eventId ? scoped(scope, eventId) + ":" : "") + id;
const indexKey = (scope: string, eventId?: string) =>
  "jiaoji-agent-history:" + scoped(scope, eventId);

export const MODULE_TITLE: Record<AgentModule, string> = {
  profile: "聊出我的画像",
  people: "找人",
  event: "办活动",
};
export const MODULE_PATH: Record<AgentModule, string> = {
  profile: "/chat",
  people: "/find",
  event: "/organizer/new/chat",
};

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function listThreads(scope: string, eventId?: string): ThreadMeta[] {
  const raw = read<ThreadMeta[]>(indexKey(scope, eventId), []);
  const history = Array.isArray(raw) ? raw : [];
  if (eventId) return history.filter((row) => row?.module === "profile" && row.eventId === eventId);
  const safe = history.filter((row) => row?.module === "event" || row?.module === "profile");
  // 旧版未记录活动和访问范围，连用户第一句话生成的标题都可能含姓名。
  try {
    const key = currentKey("people", scope);
    if (localStorage.getItem(key) !== null) localStorage.removeItem(key);
    for (const row of history) {
      if (
        row?.module === "people" &&
        typeof row.id === "string" &&
        !safe.some((item) => item.id === row.id)
      )
        localStorage.removeItem(blobKey(row.id, scope));
    }
    if (safe.length !== history.length) localStorage.setItem(indexKey(scope), JSON.stringify(safe));
  } catch {
    // 即使存储只读，旧条目也不能显示。
  }
  return safe;
}

/** 说完一轮之后记一笔：存这段对话的全文，并更新索引。空对话不记 */
export function recordThread(
  scope: string,
  module: AgentModule,
  saved: SavedThread,
  eventId?: string,
) {
  if (module === "people" || !saved.conversationId || saved.entries.length === 0) return;
  if (module === "event") eventId = undefined;
  try {
    const first = saved.entries.find((entry) => entry.kind === "me" && entry.text)?.text?.trim();
    const meta: ThreadMeta = {
      id: saved.conversationId,
      module,
      title: first ? first.slice(0, 22) : MODULE_TITLE[module],
      updatedAt: Date.now(),
      ...(eventId ? { eventId } : {}),
    };
    localStorage.setItem(blobKey(meta.id, scope, eventId), JSON.stringify(saved));
    const rest = listThreads(scope, eventId).filter((item) => item.id !== meta.id);
    const next = [meta, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const old of next.slice(MAX_THREADS))
      localStorage.removeItem(blobKey(old.id, scope, eventId));
    localStorage.setItem(indexKey(scope, eventId), JSON.stringify(next.slice(0, MAX_THREADS)));
    window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // 存不下（无痕模式）也不影响聊天
  }
}

/** 把历史里的一段放回“正在聊的”，对话页会接着它聊 */
export function openThread(scope: string, meta: ThreadMeta) {
  const { module, eventId } = meta;
  if (
    module === "people" ||
    !listThreads(scope, eventId).some(
      (row) => row.id === meta.id && row.module === module && row.eventId === eventId,
    )
  )
    return false;
  const saved = read<SavedThread | null>(blobKey(meta.id, scope, eventId), null);
  if (saved?.conversationId !== meta.id || !Array.isArray(saved.entries)) return false;
  localStorage.setItem(currentKey(module, scope, eventId), JSON.stringify(saved));
  if (module === "profile") {
    try {
      // 从其他页面点击侧栏历史时，访谈页尚未挂载，不能只靠当前窗口的事件。
      sessionStorage.setItem(interviewStepKey(scope, eventId), "chat");
    } catch {
      // 浏览器禁用会话存储时，已打开的访谈页仍能收到事件。
    }
  }
  window.dispatchEvent(
    new CustomEvent<ThreadChange>(OPEN_EVENT, {
      detail: { module, scope, eventId, selected: true },
    }),
  );
  return true;
}

export function deleteThread(scope: string, id: string, eventId?: string) {
  // Remove the server-side transcript too. It may not exist for a conversation
  // that never completed its first turn, so local deletion must stay immediate.
  discardThread(id);
  localStorage.removeItem(blobKey(id, scope, eventId));
  localStorage.setItem(
    indexKey(scope, eventId),
    JSON.stringify(listThreads(scope, eventId).filter((item) => item.id !== id)),
  );
  for (const module of ["profile", "people", "event"] as const) {
    if (eventId && module !== "profile") continue;
    const key = currentKey(module, scope, eventId);
    if (read<SavedThread | null>(key, null)?.conversationId !== id) continue;
    localStorage.removeItem(key);
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { module, scope, eventId } }));
  }
  window.dispatchEvent(new Event(HISTORY_EVENT));
}

type Access = { user_id: string; event_id: string | null; module: string; reviewable: boolean };
/** 旧对话必须明确归属通用访谈，不能在切换场次时自动绑定。侧栏标题和正文都要核对。 */
export async function canReviewProfile(
  scope: string,
  id: string,
  eventId: string | undefined,
  signal: AbortSignal,
) {
  const access = await api<Access>(
    "/conversations/" + encodeURIComponent(id) + "/access",
    "GET",
    undefined,
    AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  );
  return (
    access?.user_id === scope &&
    access.module === "profile" &&
    access.event_id === (eventId ?? null) &&
    access.reviewable === true
  );
}

export async function scopedHistory(
  scope: string,
  eventId: string | undefined,
  limit: number,
  signal: AbortSignal,
) {
  const shared = listThreads(scope);
  const profiles = (eventId ? listThreads(scope, eventId) : shared)
    .filter((item) => item.module === "profile" && item.eventId === eventId)
    .slice(0, limit);
  const allowed = await Promise.all(
    profiles.map((meta) => canReviewProfile(scope, meta.id, eventId, signal).catch(() => false)),
  );
  const history = [
    ...shared.filter((item) => item.module === "event"),
    ...profiles.filter((_, i) => allowed[i]),
  ];
  const openId = {
    profile:
      read<SavedThread | null>(currentKey("profile", scope, eventId), null)?.conversationId ?? "",
    event: read<SavedThread | null>(currentKey("event", scope), null)?.conversationId ?? "",
  };
  return { scope, eventId, history, openId };
}
