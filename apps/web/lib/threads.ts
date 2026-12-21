"use client";

/**
 * 对话历史（侧栏“对话历史”用）。目前只存在本机：服务端有完整历史，但还没有读历史的接口，
 * 等接口有了再换成服务端的；这里的函数签名不用变。
 *
 * 存法：每段对话一份（jiaoji-agent-thread:<对话编号>），一个索引（jiaoji-agent-history:<账号>），
 * 再加每个模块“正在聊的那一段”的指针（jiaoji-agent:<模块>:<账号>，在 lib/agent.ts 里）。
 */
import type { AgentModule } from "./agent";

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
  return read<ThreadMeta[]>(indexKey(scope), []);
}

/** 说完一轮之后记一笔：存这段对话的全文，并更新索引。空对话不记 */
export function recordThread(scope: string, module: AgentModule, saved: SavedThread) {
  if (!saved.conversationId || saved.entries.length === 0) return;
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
  const blob = localStorage.getItem(blobKey(meta.id));
  if (!blob) return false;
  localStorage.setItem(currentKey(meta.module, scope), blob);
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { module: meta.module, scope } }));
  return true;
}

export function deleteThread(scope: string, id: string) {
  // Remove the server-side transcript too. It may not exist for a conversation
  // that never completed its first turn, so local deletion must stay immediate.
  void fetch(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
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
