"use client";

/**
 * 和 AI 对话：发一轮、读实时流，把事件整理成对话里的条目（我说的、AI 说的、工具卡片、选项卡）。
 * 接口见 services/agent/src（任务 10）：POST /api/conversations/{id}/turns 返回 SSE，事件格式见 @jiaoji/schema 的 sse.ts。
 *
 * 一个模块（办活动、画像、找人）在一个账号下对应一段对话，条目存在本机，刷新页面后接着聊；
 * 服务端有完整历史，但还没有读历史的接口，所以界面上的记录以本机为准。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isPeopleDirective } from "@/src/modules/people/directive-view";
import type { PeopleDirective } from "@/src/modules/people/directive-view";
import { isProfileDirective } from "@/src/modules/profile/directives";
import type { ProfileDirective } from "@/src/modules/profile/directives";
import { OPEN_EVENT, recordThread } from "./threads";

export type AgentModule = "profile" | "event" | "people";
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

/** SSE 文本里切出一个个事件块 */
function* blocks(text: string): Generator<{ type: string; data: unknown }> {
  for (const block of text.split("\n\n")) {
    let type = "";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!type || !data.length) continue;
    try {
      yield { type, data: JSON.parse(data.join("\n")) };
    } catch {
      // 不完整的块跳过，下一次读到完整的
    }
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
  const [state, setState] = useState<Saved>({ conversationId: "", entries: [], round: 0 });
  const [busy, setBusy] = useState(false);
  const counter = useRef(0);
  const live = useRef(state);
  const opts = useRef(options);
  opts.current = options;
  live.current = state;

  // 打开页面时先用本机存的那段对话；没有就新开一段。侧栏从历史里换了一段时也走这里
  useEffect(() => {
    if (!scope) return;
    const load = () => {
      let saved: Saved | null = null;
      try {
        saved = JSON.parse(localStorage.getItem(storageKey(module, scope)) ?? "null");
      } catch {
        saved = null;
      }
      const next = saved?.conversationId
        ? { ...saved, entries: settle(saved.entries) }
        : { conversationId: crypto.randomUUID(), entries: [], round: 0 };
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
  }, [module, scope]);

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

  const patch = useCallback((change: (entries: Entry[]) => Entry[], round?: number) => {
    setState((current) => ({
      ...current,
      entries: change(current.entries),
      round: round ?? current.round,
    }));
  }, []);

  const send = useCallback(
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

      const fail = (reason: string) =>
        patch((entries) => [...entries, { id: ++counter.current, kind: "error", text: reason }]);
      try {
        const response = await fetch(`/api/conversations/${conversationId}/turns`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: message, module }),
        });
        if (response.status === 401) {
          opts.current.onUnauthorized?.();
          return fail("登录已经过期了，重新登录一下就能接着聊");
        }
        if (!response.ok || !response.body) {
          const body = await response.json().catch(() => null);
          return fail(body?.error?.message ?? "AI 暂时连不上，稍后再试");
        }

        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = "";
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          pending += chunk.value;
          const cut = pending.lastIndexOf("\n\n");
          if (cut === -1) continue;
          const ready = pending.slice(0, cut + 2);
          pending = pending.slice(cut + 2);
          for (const { type, data } of blocks(ready))
            handle(type, data as Record<string, unknown>, next);
        }
      } catch {
        fail("网络断了，稍后再发一次");
      } finally {
        patch(settle);
        setBusy(false);
      }
    },
    [busy, module, patch],
  );

  function handle(type: string, data: Record<string, unknown>, round: number) {
    if (type === "message.delta") {
      const messageId = String(data.message_id);
      const delta = String(data.delta ?? "");
      // 第一段文字到了才建这条，这样它排在前面的工具卡片后面
      patch((entries) => {
        const at = entries.findIndex(
          (entry) => entry.kind === "ai" && entry.messageId === messageId,
        );
        if (at === -1)
          return [...entries, { id: ++counter.current, kind: "ai", messageId, text: delta }];
        return entries.map((entry, i) =>
          i === at && entry.kind === "ai" ? { ...entry, text: entry.text + delta } : entry,
        );
      });
    } else if (type === "tool.started") {
      const tool = String(data.tool);
      // ui.* 是前端指令，由 ui.directive 渲染成卡片，不再显示成工具调用
      if (tool.startsWith("ui.")) return;
      patch((entries) => [
        ...entries,
        {
          id: ++counter.current,
          kind: "tool",
          callId: String(data.call_id),
          tool,
          summary: String(data.summary ?? ""),
          status: "running",
          startedAt: Date.now(),
        },
      ]);
    } else if (type === "tool.finished") {
      const tool = String(data.tool);
      const ok = data.ok === true;
      patch((entries) =>
        entries.map((entry) =>
          entry.kind === "tool" && entry.callId === String(data.call_id)
            ? {
                ...entry,
                status: ok ? "success" : "error",
                summary: String(data.summary ?? entry.summary),
              }
            : entry,
        ),
      );
      opts.current.onToolFinished?.(tool, ok);
    } else if (type === "ui.directive" && data.tool === "ui.ask_choice") {
      const args = (data.args ?? {}) as {
        question?: string;
        options?: ChoiceOption[];
        multi?: boolean;
      };
      if (!args.question || !Array.isArray(args.options) || args.options.length < 2) return;
      patch((entries) => [
        ...entries,
        {
          id: ++counter.current,
          kind: "choice",
          round,
          question: args.question!,
          options: args.options!,
          multi: args.multi === true,
        },
      ]);
    } else if (type === "ui.directive" && data.tool === "ui.request_upload") {
      // AI 请对方发资料：对话里放一张真的上传卡片（文件直传、贴链接）
      const args = (data.args ?? {}) as { kinds?: Array<"file" | "link" | "photo">; hint?: string };
      patch((entries) => [
        ...entries,
        {
          id: ++counter.current,
          kind: "upload",
          round,
          kinds: args.kinds?.length ? args.kinds : ["file", "link", "photo"],
          hint: args.hint,
        },
      ]);
    } else if (type === "ui.directive" && isPeopleDirective(data)) {
      patch((entries) => [
        ...entries,
        { id: ++counter.current, kind: "ui", directive: data as PeopleDirective },
      ]);
    } else if (type === "ui.directive" && isProfileDirective(data)) {
      patch((entries) => [
        ...entries,
        { id: ++counter.current, kind: "profile-ui", round, directive: data as ProfileDirective },
      ]);
    } else if (type === "run.error") {
      patch((entries) => [
        ...entries,
        {
          id: ++counter.current,
          kind: "error",
          text: "这轮对话中断了。工具卡片里标记为完成的步骤已执行，请核对页面当前状态后再继续。",
        },
      ]);
    }
  }

  const reset = useCallback(() => {
    if (scope) localStorage.removeItem(storageKey(module, scope));
    counter.current = 0;
    setState({ conversationId: crypto.randomUUID(), entries: [], round: 0 });
  }, [module, scope]);

  const notice = useCallback(
    (text: string) =>
      patch((entries) => [...entries, { id: ++counter.current, kind: "error", text }]),
    [patch],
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
