"use client";

import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { sendTurn, readEvents } from "@jiaoji/api-client";
/**
 * 和 AI 对话：发一轮、读实时流，把事件整理成对话里的条目（我说的、AI 说的、工具卡片、选项卡）。
 * 接口见 services/agent/src（任务 10）：POST /api/conversations/{id}/turns 返回 SSE，事件格式见 @jiaoji/schema 的 sse.ts。
 *
 * 办活动按账号、画像按账号和场次在本机保留记录。找人和普通活动问答必须走 assistant-session 的授权回看。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { applyThreadEvent } from "./thread-events";
import type { PeopleDirective } from "@jiaoji/feature-discovery/directive-view";
import type { ProfileDirective } from "@jiaoji/feature-profile/directives";
import {
  OPEN_EVENT,
  recordThread,
  currentKey,
  canReviewProfile,
  type ThreadChange,
} from "@jiaoji/web-kit/lib/threads";

import type { AgentModule as Module } from "@jiaoji/web-kit/lib/threads";
export type AgentModule = Exclude<Module, "people">;
export type ChoiceOption = { label: string; description?: string };

export type Entry =
  | { id: number; kind: "me"; text: string }
  | { id: number; kind: "ai"; messageId: string; text: string }
  | {
      id: number;
      kind: "tool";
      callId: string;
      tool: string;
      summary: string;
      status: "running" | "success" | "error";
      startedAt?: number;
    }
  | {
      id: number;
      kind: "choice";
      round: number;
      question: string;
      options: ChoiceOption[];
      multi: boolean;
    }
  /** 找人的界面指令（简卡、详情、对比表、我理解的需求、候选夹），由推荐模块渲染 */
  | { id: number; kind: "ui"; directive: PeopleDirective; claimOpen?: () => boolean }
  /** 画像访谈的选项卡、确认卡、预览卡；round 是它出现时的轮次 */
  | { id: number; kind: "profile-ui"; round: number; directive: ProfileDirective }
  | {
      id: number;
      kind: "upload";
      round: number;
      kinds: Array<"file" | "link" | "photo">;
      hint?: string;
    }
  | { id: number; kind: "error"; text: string };

type Saved = {
  conversationId: string;
  entries: Entry[];
  round: number;
  historyFailed?: boolean;
  owner?: string;
};

export type AgentThread = {
  conversationId: string;
  entries: Entry[];
  /** 已经发过几条话；选项卡靠它判断自己是不是最新的一问 */
  round: number;
  busy: boolean;
  /** silent：不在对话里显示这条（用来让 AI 先开口） */
  send: (text: string, options?: { silent?: boolean }) => Promise<void>;
  /** 在对话里放一条只给本人看的提示（不发给 AI） */
  notice: (text: string) => void;
  reset: () => void;
  historyFailed?: boolean;
  retryHistory: () => void;
};

type Options = {
  eventId?: string;
  /** 收到某个工具调用完成时回调（办活动的预览据此刷新） */
  onToolFinished?: (tool: string, ok: boolean) => void;
  onUnauthorized?: () => void;
};

/** 上一轮中途断掉（刷新、断网、超时）时，工具卡片会一直转圈；收尾时把还在“进行中”的标成没完成 */
function settle(entries: Entry[]): Entry[] {
  if (!entries.some((entry) => entry.kind === "tool" && entry.status === "running")) return entries;
  return entries.map((entry) =>
    entry.kind === "tool" && entry.status === "running"
      ? { ...entry, status: "error" as const, summary: "这一步没有做完" }
      : entry,
  );
}

const pending: Saved = { conversationId: "", entries: [], round: 0 };

function useThreadState(options: Options) {
  const [state, setState] = useState<Saved>(pending);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const counter = useRef(0);
  const live = useRef(state);
  const opts = useRef(options);
  opts.current = options;
  live.current = state;
  const patch = useCallback((change: (entries: Entry[]) => Entry[], round?: number) => {
    setState((current) => ({
      ...current,
      entries: change(current.entries),
      round: round ?? current.round,
    }));
  }, []);
  return { state, setState, busy, setBusy, counter, live, opts, patch, active };
}

type ThreadState = ReturnType<typeof useThreadState>;
function localCopy(key: string): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

async function readSavedThread(target: ThreadChange, signal: AbortSignal): Promise<Saved> {
  const { module, scope, eventId } = target;
  const owner = currentKey(module, scope, eventId);
  const saved = localCopy(owner);
  if (
    !saved?.conversationId ||
    !Array.isArray(saved.entries) ||
    (module === "profile" && !saved.entries.length)
  )
    return { conversationId: newRequestId(), entries: [], round: 0, owner };
  const { conversationId, entries, round } = saved;
  if (module === "profile") {
    if (
      !/^[A-Za-z0-9_-]+$/.test(conversationId) ||
      !(await canReviewProfile(scope, conversationId, eventId, signal))
    )
      throw new Error("无法核对访谈记录");
  }
  return { conversationId, entries: settle(entries), round, owner };
}

function useThreadHistory(
  module: AgentModule,
  scope: string | null,
  eventId: string | undefined,
  { counter, setState, active, setBusy }: ThreadState,
) {
  useEffect(() => {
    if (!scope) return;
    const load = () => {
      active.current?.abort();
      const owner = new AbortController();
      active.current = owner;
      setBusy(false);
      setState(pending);
      void readSavedThread({ module, scope, eventId }, owner.signal)
        .then((next) => {
          if (owner.signal.aborted) return;
          counter.current = next.entries.reduce((max, entry) => Math.max(max, entry.id), 0);
          setState(next);
        })
        .catch(() => {
          if (!owner.signal.aborted) setState({ ...pending, historyFailed: true });
        });
    };
    load();
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<ThreadChange>).detail;
      if (detail.module === module && detail.scope === scope && detail.eventId === eventId) load();
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      active.current?.abort();
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [module, scope, eventId, counter, active, setState, setBusy]);
}

// 对话在一轮结束后再写入。没有发过话的访谈在服务端还不存在，不作为旧记录保留。
function useStoreThread(
  module: AgentModule,
  scope: string | null,
  eventId: string | undefined,
  { state, busy }: ThreadState,
) {
  useEffect(() => {
    if (
      !scope ||
      !state.conversationId ||
      busy ||
      state.owner !== currentKey(module, scope, eventId)
    )
      return;
    if (module === "profile" && !state.entries.length) return;
    const { conversationId, entries, round } = state;
    const saved = { conversationId, entries, round };
    try {
      localStorage.setItem(state.owner, JSON.stringify(saved));
      recordThread(scope, module, saved, eventId);
    } catch {
      // 无痕窗口可以继续聊天。
    }
  }, [module, scope, eventId, state, busy]);
}

function sendMessage(
  module: AgentModule,
  conversationId: string,
  message: string,
  eventId?: string,
  owner?: AbortSignal,
) {
  if (module === "event") return sendTurn(conversationId, message, module);
  const timeout = AbortSignal.timeout(120000);
  const signal = owner ? AbortSignal.any([owner, timeout]) : timeout;
  return sendTurn(conversationId, message, module, signal, eventId);
}

async function receiveTurn(
  module: AgentModule,
  conversationId: string,
  message: string,
  next: number,
  { patch, counter, opts }: Pick<ThreadState, "patch" | "counter" | "opts">,
  owner?: AbortSignal,
) {
  const fail = (reason: string) =>
    patch((entries) => [...entries, { id: ++counter.current, kind: "error", text: reason }]);
  try {
    const response = await sendMessage(
      module,
      conversationId,
      message,
      opts.current.eventId,
      owner,
    );
    if (owner?.aborted) return;
    if (response.status === 401) {
      opts.current.onUnauthorized?.();
      return fail("登录已经过期了，重新登录一下就能接着聊");
    }
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => null);
      if (!owner?.aborted) fail(body?.error?.message ?? "AI 暂时连不上，稍后再试");
      return;
    }

    await readEvents(
      response.body,
      (type, data) =>
        !owner?.aborted && applyThreadEvent({ patch, counter, opts }, type, data, next),
    );
  } catch {
    if (!owner?.aborted) fail("网络断了，稍后再发一次");
  }
}
function useSendTurn(
  module: AgentModule,
  { live, busy, setBusy, patch, counter, opts, active }: ThreadState,
) {
  return useCallback(
    async (text: string, { silent = false }: { silent?: boolean } = {}) => {
      const message = text.trim();
      const { conversationId, round } = live.current;
      if (!message || !conversationId || busy) return;
      const owner = active.current?.signal;
      if (owner?.aborted) return;
      setBusy(true);
      const next = round + 1;
      patch(
        (entries) =>
          silent ? entries : [...entries, { id: ++counter.current, kind: "me", text: message }],
        next,
      );

      try {
        await receiveTurn(module, conversationId, message, next, { patch, counter, opts }, owner);
      } finally {
        if (!owner?.aborted) {
          patch(settle);
          setBusy(false);
        }
      }
    },
    [busy, module, patch, counter, opts, setBusy, live, active],
  );
}

function clearCurrent(owner: string) {
  try {
    localStorage.removeItem(owner);
  } catch {
    /* 无痕窗口仍可新开对话。 */
  }
}

/**
 * scope 是账号 ID，没读到账号前传 null，这时什么都不做。
 * 刚打开页面时先用本机存的那段对话；没有就新开一段。
 */
export function useAgentThread(
  module: AgentModule,
  scope: string | null,
  options: Options = {},
): AgentThread {
  const thread = useThreadState(options);
  const { counter, setState, patch, state, busy } = thread;
  const eventId = module === "profile" ? options.eventId : undefined;
  useThreadHistory(module, scope, eventId, thread);
  useStoreThread(module, scope, eventId, thread);
  const send = useSendTurn(module, thread);
  const retryHistory = () =>
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { module, scope, eventId } }));
  const reset = useCallback(() => {
    if (!scope) return;
    const owner = currentKey(module, scope, eventId);
    clearCurrent(owner);
    counter.current = 0;
    setState({ conversationId: newRequestId(), entries: [], round: 0, owner });
  }, [module, scope, eventId, counter, setState]);

  const notice = useCallback(
    (text: string) =>
      patch((entries) => [...entries, { id: ++counter.current, kind: "error", text }]),
    [patch, counter],
  );

  return {
    conversationId: state.conversationId,
    entries: state.entries,
    round: state.round,
    busy,
    send,
    notice,
    reset,
    historyFailed: state.historyFailed,
    retryHistory,
  };
}
