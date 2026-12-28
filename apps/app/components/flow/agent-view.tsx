"use client";

import type { ReactNode } from "react";
import { ToolCallCard } from "@jiaoji/web-kit/components/aui/tool-call-card-clean";
import type { AgentThread, Entry } from "@/lib/agent";
import { ProfileDirectiveView } from "@jiaoji/feature-profile/cards";
import type { DraftView } from "@jiaoji/feature-profile/use-draft";
import { PeopleDirectiveView } from "@jiaoji/feature-discovery/directive-view";
import type { PersonDetail } from "@jiaoji/schema";
import { ChoiceQuestion } from "./ask-choice";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";
import { Mine, type Item } from "./thread";
import { UploadCard } from "./upload-card";

/** 工具调用显示成人话。没列出来的显示工具名 */
const TOOL_LABEL: Record<string, string> = {
  "event.get_draft": "查看活动草稿",
  "event.propose": "写进活动草稿",
  "match.event_info": "查看当前活动信息",
  "activity.schedule": "查日程",
  "activity.teams": "看有哪些队伍",
  "activity.projects": "看项目看板",
  "activity.contest": "查比赛安排",
  "activity.games": "看打卡和抽奖",
  "activity.mine": "看你在本场的进度",
  "activity.person": "看 TA 在本场做了什么",
  "activity.organizer": "查主办方信息",
  "match.find": "在这场活动里找人",
  "match.browse": "翻看这场的人",
  "match.get_person": "读 TA 写的资料",
  "match.ask_about": "查 TA 的资料来回答",
  "match.compare": "对比几位",
  "match.feedback": "记下你的反馈",
  "match.introduce": "打开好友申请窗",
  "ui.show_skills": "核对能力和出处",
  "profile.get_context": "读活动和你的资料",
  "profile.propose": "写进画像",
  "profile.get_draft": "看看现在的画像",
  "material.list": "看你给了哪些资料",
  "material.fetch_link": "读你给的链接",
  "material.read": "读你给的资料",
  "material.request_avatar": "准备头像预览",
  "material.describe_photo": "看你给的图片",
};

/** 卡片收起后显示“你的回答”。活动助手刷新后不保留用户原话。 */
function answerAfter(entries: Entry[], index: number): string | undefined {
  for (let i = index + 1; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.kind === "me")
      return entry.text.length > 80 ? `${entry.text.slice(0, 80)}…` : entry.text;
  }
  return undefined;
}

type EntryOf<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;

function toolItem(entry: EntryOf<"tool">): Item {
  return {
    id: entry.id,
    from: "block",
    node: (
      <ToolCallCard
        name={TOOL_LABEL[entry.tool] ?? entry.tool}
        summary={entry.summary}
        status={entry.status}
        startedAt={entry.status === "running" ? entry.startedAt : undefined}
      />
    ),
  };
}

function choiceItem(entry: EntryOf<"choice">, ownHint: string, answer: string | undefined): Item {
  return {
    id: entry.id,
    from: "block",
    node: (
      <>
        <p className="tp-say tp-say-plain">{entry.question}</p>
        <ChoiceQuestion
          turn={entry.round}
          options={entry.options.map((o) => ({ title: o.label, summary: o.description }))}
          multi={entry.multi}
          ownHint={ownHint}
          answer={answer}
        />
      </>
    ),
  };
}

// 只关联本段卡片之后的助手正文。工具结果、错误和下一回合不替代本轮解释。
function hasReplyAfter(entries: Entry[], index: number) {
  for (let i = index + 1; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.kind === "me" || entry.kind === "ui") break;
    if (entry.kind === "ai" && entry.text.trim()) return true;
  }
  return false;
}

function peopleItem(
  entry: EntryOf<"ui">,
  people: Parameters<typeof agentItems>[2],
  hasReply: boolean,
): Item {
  if (!people) return { id: entry.id, from: "wide", node: null };
  return {
    id: entry.id,
    from: "wide",
    node: (
      <PeopleDirectiveView
        directive={entry.directive}
        claimOpen={entry.claimOpen}
        hasReply={hasReply}
        {...people}
      />
    ),
  };
}

function profileItem(
  entry: EntryOf<"profile-ui">,
  profile: Parameters<typeof agentItems>[3],
  answer: string | undefined,
): Item {
  return {
    id: entry.id,
    from: "wide",
    node: (
      <ProfileDirectiveView
        directive={entry.directive}
        round={entry.round}
        apply={profile?.apply ?? (() => {})}
        answer={answer}
      />
    ),
  };
}

function uploadItem(entry: EntryOf<"upload">, answer: string | undefined): Item {
  return {
    id: entry.id,
    from: "wide",
    node: <UploadCard turn={entry.round} kinds={entry.kinds} hint={entry.hint} answer={answer} />,
  };
}

function errorItem(entry: EntryOf<"error">): Item {
  return {
    id: entry.id,
    from: "ai",
    node: (
      <p className="tp-register-error" role="status">
        {entry.text}
      </p>
    ),
  };
}

/** 把 AI 对话里的条目变成 Thread 能显示的消息 */
export function agentItems(
  entries: Entry[],
  ownHint = "自己写一个",
  /** 找人的简卡点开详情要带上对话 ID，详情里才有这次的逐条对照 */
  people?: {
    load: (id: string, recommendationId?: string, signal?: AbortSignal) => Promise<PersonDetail>;
    say: (text: string) => void;
    eventId?: string;
    conversationId?: string;
    userId?: string;
    allowIntroduce?: boolean;
  },
  /** 画像：卡片上的点选写进画像后，把新的草稿交回侧栏 */
  profile?: { apply: (next: DraftView) => void },
): Item[] {
  return entries.map((entry, index): Item => {
    switch (entry.kind) {
      case "me":
        return { id: entry.id, from: "me", node: <Mine text={entry.text} files={[]} /> };
      case "ai":
        return {
          id: entry.id,
          from: "ai",
          node: <p className="tp-say tp-say-plain">{entry.text}</p>,
        };
      case "tool":
        return toolItem(entry);
      case "choice":
        return choiceItem(entry, ownHint, answerAfter(entries, index));
      case "ui":
        return peopleItem(entry, people, hasReplyAfter(entries, index));
      case "profile-ui":
        return profileItem(entry, profile, answerAfter(entries, index));
      case "upload":
        return uploadItem(entry, answerAfter(entries, index));
      case "error":
        return errorItem(entry);
    }
  });
}

/** 让对话里的选项卡能把答案交回这段对话 */
export function AgentView({
  thread,
  children,
}: {
  thread: Pick<AgentThread, "round" | "busy" | "send">;
  children: ReactNode;
}) {
  return (
    <ChatContext.Provider
      value={{ turn: thread.round, waiting: thread.busy, send: (text) => void thread.send(text) }}
    >
      {children}
    </ChatContext.Provider>
  );
}
