"use client";

import { sendTurn, readEvents } from "@jiaoji/api-client";
/**
 * 和 AI 对话：发一轮、读实时流，把事件整理成对话里的条目（我说的、AI 说的、工具卡片、选项卡）。
 * 接口见 services/agent/src（任务 10）：POST /api/conversations/{id}/turns 返回 SSE，事件格式见 @jiaoji/schema 的 sse.ts。
 *
 * 一个模块（办活动、画像、找人）在一个账号下对应一段对话，条目存在本机，刷新页面后接着聊；
 * 服务端有完整历史，但还没有读历史的接口，所以界面上的记录以本机为准。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { applyThreadEvent } from "./thread-events";
import type { PeopleDirective } from "@jiaoji/feature-discovery/directive-view";
import type { ProfileDirective } from "@jiaoji/feature-profile/directives";
import { OPEN_EVENT, recordThread } from "@jiaoji/web-kit/lib/threads";

import type { AgentModule } from "@jiaoji/web-kit/lib/threads";
export type { AgentModule } from "@jiaoji/web-kit/lib/threads";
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
  | { id: number; kind: "ui"; directive: PeopleDirective }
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

type Saved = { conversationId: string; entries: Entry[]; round: number };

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
};

type Options = {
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

const storageKey = (module: AgentModule, scope: string) => `jiaoji-agent:${module}:${scope}`;

function useThreadState(options: Options) {
  const [state, setState] = useState<Saved>({ conversationId: "", entries: [], round: 0 });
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
  return { state, setState, busy, setBusy, counter, live, opts, patch };
}

type ThreadState = ReturnType<typeof useThreadState>;
function readSavedThread(module: AgentModule, scope: string): Saved {
  let saved: Saved | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey(module, scope)) ?? "null");
  } catch {
    saved = null;
  }
  return saved?.conversationId
    ? { ...saved, entries: settle(saved.entries) }
    : { conversationId: crypto.randomUUID(), entries: [], round: 0 };
}

function useThreadHistory(
  module: AgentModule,
  scope: string | null,
  { counter, setState, state, busy }: ThreadState,
) {
  // 打开页面时先用本机存的那段对话；没有就新开一段。侧栏从历史里换了一段时也走这里
  useEffect(() => {
    if (!scope) return;
    const load = () => {
      const next = readSavedThread(module, scope);
      counter.current = next.entries.reduce((max, entry) => Math.max(max, entry.id), 0);
      setState(next);
    };
    load();
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ module: string; scope: string }>).detail;
      if (detail.module === module && detail.scope === scope) load();
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [module, scope, counter, setState]);

  // 每次说完一轮存一下（正在流的时候不存，免得存半句）
  useEffect(() => {
    if (!scope || !state.conversationId || busy) return;
    try {
      localStorage.setItem(storageKey(module, scope), JSON.stringify(state));
      recordThread(scope, module, state);
    } catch {
      // 存不下（无痕模式）也不影响聊天
    }
  }, [module, scope, state, busy]);
}

async function receiveTurn(
  module: AgentModule,
  conversationId: string,
  message: string,
  next: number,
  { patch, counter, opts }: Pick<ThreadState, "patch" | "counter" | "opts">,
) {
  const fail = (reason: string) =>
    patch((entries) => [...entries, { id: ++counter.current, kind: "error", text: reason }]);
  try {
    const response = await sendTurn(conversationId, message, module);
    if (response.status === 401) {
      opts.current.onUnauthorized?.();
      return fail("登录已经过期了，重新登录一下就能接着聊");
    }
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => null);
      return fail(body?.error?.message ?? "AI 暂时连不上，稍后再试");
    }

    await readEvents(response.body, (type, data) =>
      applyThreadEvent({ patch, counter, opts }, type, data, next),
    );
  } catch {
    fail("网络断了，稍后再发一次");
  }
}
function useSendTurn(
  module: AgentModule,
  { live, busy, setBusy, patch, counter, opts }: ThreadState,
) {
  return useCallback(
    async (text: string, { silent = false }: { silent?: boolean } = {}) => {
      const message = text.trim();
      const { conversationId, round } = live.current;
      if (!message || !conversationId || busy) return;
      setBusy(true);
      const next = round + 1;
      patch(
        (entries) =>
          silent ? entries : [...entries, { id: ++counter.current, kind: "me", text: message }],
        next,
      );

      try {
        await receiveTurn(module, conversationId, message, next, { patch, counter, opts });
      } finally {
        patch(settle);
        setBusy(false);
      }
    },
    [busy, module, patch, counter, opts, setBusy, live],
  );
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
  useThreadHistory(module, scope, thread);
  const send = useSendTurn(module, thread);
  const reset = useCallback(() => {
    if (scope) localStorage.removeItem(storageKey(module, scope));
    counter.current = 0;
    setState({ conversationId: crypto.randomUUID(), entries: [], round: 0 });
  }, [module, scope, counter, setState]);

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
  };
}
