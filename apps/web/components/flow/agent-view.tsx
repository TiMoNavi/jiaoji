"use client";

import type { ReactNode } from "react";
import { ToolCallCard } from "@/components/aui/tool-call-card-clean";
import type { AgentThread, Entry } from "@/lib/agent";
import { ChoiceQuestion } from "./ask-choice";
import { ChatContext } from "./chat-context";
import { Mine, type Item } from "./thread";

/** 工具调用显示成人话。没列出来的显示工具名 */
const TOOL_LABEL: Record<string, string> = {
  "event.get_draft": "查看活动草稿",
  "event.propose": "写进活动草稿",
  "profile.get_context": "读活动和你的资料",
  "profile.propose": "写进画像",
  "material.read": "读你给的资料",
};

/** 把 AI 对话里的条目变成 Thread 能显示的消息 */
export function agentItems(entries: Entry[], ownHint = "自己写一个"): Item[] {
  return entries.map((entry): Item => {
    switch (entry.kind) {
      case "me":
        return { id: entry.id, from: "me", node: <Mine text={entry.text} files={[]} /> };
      case "ai":
        return { id: entry.id, from: "ai", node: <p className="tp-say tp-say-plain">{entry.text}</p> };
      case "tool":
        return {
          id: entry.id,
          from: "block",
          node: <ToolCallCard name={TOOL_LABEL[entry.tool] ?? entry.tool} summary={entry.summary} status={entry.status} startedAt={entry.status === "running" ? Date.now() : undefined} />,
        };
      case "choice":
        return {
          id: entry.id,
          from: "block",
          node: (
            <>
              <p className="tp-say tp-say-plain">{entry.question}</p>
              <ChoiceQuestion turn={entry.round} options={entry.options.map((o) => ({ title: o.label, summary: o.description }))} multi={entry.multi} ownHint={ownHint} />
            </>
          ),
        };
      case "error":
        return { id: entry.id, from: "ai", node: <p className="tp-register-error" role="status">{entry.text}</p> };
    }
  });
}

/** 让对话里的选项卡能把答案交回这段对话 */
export function AgentView({ thread, children }: { thread: AgentThread; children: ReactNode }) {
  return <ChatContext.Provider value={{ turn: thread.round, waiting: thread.busy, send: (text) => void thread.send(text) }}>{children}</ChatContext.Provider>;
}
