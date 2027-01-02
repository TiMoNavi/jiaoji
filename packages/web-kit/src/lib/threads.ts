"use client";

import { discardThread } from "@jiaoji/api-client";
/**
 * 办活动和画像的对话历史。找人助手只允许服务端复核后回看，不保留本机正文和标题。
 *
 * 存法：每段对话一份（jiaoji-agent-thread:<对话编号>），一个索引（jiaoji-agent-history:<账号>），
 * 再加每个模块“正在聊的那一段”的指针（jiaoji-agent:<模块>:<账号>，在 lib/agent.ts 里）。
 */
export type AgentModule = "profile" | "event" | "people";

export type ThreadMeta = { id: string; module: AgentModule; title: string; updatedAt: number };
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
const currentKey = (module: AgentModule, scope: string) => `jiaoji-agent:${module}:${scope}`;
const blobKey = (id: string) => `jiaoji-agent-thread:${id}`;
const indexKey = (scope: string) => `jiaoji-agent-history:${scope}`;

export const MODULE_TITLE: Record<AgentModule, string> = {
  profile: "聊出我的画像",
  people: "找人",
  event: "办活动",
};
export const MODULE_PATH: Record<AgentModule, string> = {
  profile: "/chat",
  people: "/find",
  event: "/organizer/new",
};

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function listThreads(scope: string): ThreadMeta[] {
  const raw = read<ThreadMeta[]>(indexKey(scope), []);
  const history = Array.isArray(raw) ? raw : [];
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
        localStorage.removeItem(blobKey(row.id));
    }
    if (safe.length !== history.length) localStorage.setItem(indexKey(scope), JSON.stringify(safe));
  } catch {
    // 即使存储只读，旧条目也不能显示。
  }
  return safe;
}

/** 说完一轮之后记一笔：存这段对话的全文，并更新索引。空对话不记 */
export function recordThread(scope: string, module: AgentModule, saved: SavedThread) {
  if (module === "people" || !saved.conversationId || saved.entries.length === 0) return;
  try {
    const first = saved.entries.find((entry) => entry.kind === "me" && entry.text)?.text?.trim();
    const meta: ThreadMeta = {
      id: saved.conversationId,
      module,
      title: first ? first.slice(0, 22) : MODULE_TITLE[module],
      updatedAt: Date.now(),
    };
    localStorage.setItem(blobKey(meta.id), JSON.stringify(saved));
    const rest = listThreads(scope).filter((item) => item.id !== meta.id);
    const next = [meta, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const old of next.slice(MAX_THREADS)) localStorage.removeItem(blobKey(old.id));
    localStorage.setItem(indexKey(scope), JSON.stringify(next.slice(0, MAX_THREADS)));
    window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // 存不下（无痕模式）也不影响聊天
  }
}

/** 把历史里的一段放回“正在聊的”，对话页会接着它聊 */
export function openThread(scope: string, meta: ThreadMeta) {
  if (
    meta.module === "people" ||
    !listThreads(scope).some((row) => row.id === meta.id && row.module === meta.module)
  )
    return false;
  const saved = read<SavedThread | null>(blobKey(meta.id), null);
  if (saved?.conversationId !== meta.id || !Array.isArray(saved.entries)) return false;
  localStorage.setItem(currentKey(meta.module, scope), JSON.stringify(saved));
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { module: meta.module, scope } }));
  return true;
}

export function deleteThread(scope: string, id: string) {
  // Remove the server-side transcript too. It may not exist for a conversation
  // that never completed its first turn, so local deletion must stay immediate.
  discardThread(id);
  localStorage.removeItem(blobKey(id));
  localStorage.setItem(
    indexKey(scope),
    JSON.stringify(listThreads(scope).filter((item) => item.id !== id)),
  );
  let module: AgentModule | undefined;
  try {
    const active = JSON.parse(localStorage.getItem(currentKey("profile", scope)) ?? "null");
    if (active?.conversationId === id) module = "profile";
    for (const candidate of ["people", "event"] as const) {
      const saved = JSON.parse(localStorage.getItem(currentKey(candidate, scope)) ?? "null");
      if (saved?.conversationId === id) module = candidate;
    }
  } catch {
    // A malformed local entry should not prevent removing the history row.
  }
  if (module) {
    localStorage.removeItem(currentKey(module, scope));
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { module, scope } }));
  }
  window.dispatchEvent(new Event(HISTORY_EVENT));
}
