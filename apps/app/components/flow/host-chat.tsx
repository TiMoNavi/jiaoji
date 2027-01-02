"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAgentThread } from "@/lib/agent";
import { goLogin, useSession } from "@jiaoji/web-kit/lib/session";
import { Cloud, SkyImage } from "@jiaoji/web-kit/sky";
import { MODULE_PATH } from "@jiaoji/web-kit/lib/threads";
import { EventCanvas, type CanvasTarget } from "@jiaoji/feature-event/event-canvas";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import { AgentView, agentItems } from "./agent-view";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { Thread, type Item } from "./thread";
import "./conversation-sky.css";

const IDEAS = [
  "周末在杭州办一场智能硬件黑客松，大概一百人",
  "想在河畔书屋办一场产品设计读书会",
  "学校的春季技术交流日，分两个会场",
  "创业者和投资人的闭门茶话会，二十人左右",
];

const continuation = "jiaoji-event-chat-target";

function useContinuation(
  target: CanvasTarget | undefined,
  thread: ReturnType<typeof useAgentThread>,
) {
  const { busy, send } = thread;
  useEffect(() => {
    if (busy || target?.status !== "ready" || !target.eventId) return;
    try {
      const saved = JSON.parse(localStorage.getItem(continuation) ?? "null");
      if (saved?.conversationId !== target.conversationId) return;
      localStorage.removeItem(continuation);
      if (saved.eventId === target.eventId && !target.pending) {
        void send("我想继续修改这场活动，请先读取当前活动内容。");
      }
    } catch {
      // 浏览器禁用了本地存储时仍可以手动发送。
    }
  }, [target, busy, send]);
}

function useHostThread(account: string | null) {
  const router = useRouter();
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<CanvasTarget>();
  const thread = useAgentThread("event", account, {
    onToolFinished: (tool) => tool.startsWith("event.") && setRefresh((n) => n + 1),
    onUnauthorized: () => goLogin(MODULE_PATH.event),
  });
  const target = preview?.conversationId === thread.conversationId ? preview : undefined;
  useContinuation(target, thread);
  const first = thread.entries.length === 0 && !target?.eventId;
  const retry = () => setRefresh((n) => n + 1);
  // 即使工具改稿后网络中断、没收到结束通知，也要在这一轮后重新读取。
  const refreshKey = refresh + (thread.busy ? 0 : thread.round);
  return { router, thread, first, target, setPreview, refreshKey, retry };
}

type Host = ReturnType<typeof useHostThread>;

function hostActions({ router, thread, first, target, retry }: Host) {
  const href = target?.eventId ? `/organizer/${target.eventId}#event-edit` : "/organizer/new";
  const unresolved = !first && (!target || target.status === "loading");
  const expired = target?.status === "expired";
  const retrying = !first && target?.status === "error";
  return (
    <div className="tp-host-top">
      <button
        type="button"
        className="tp-ghost"
        disabled={thread.busy || unresolved || target?.pending}
        onClick={
          expired ? () => goLogin(MODULE_PATH.event) : retrying ? retry : () => router.push(href)
        }
      >
        {expired ? "重新登录" : retrying ? "重试预览" : target?.eventId ? "手动修改" : "直接填表"}
      </button>
      {!first && (
        <button type="button" className="tp-ghost" disabled={thread.busy} onClick={thread.reset}>
          重新开始
        </button>
      )}
    </div>
  );
}

function hostPrompt({ first, target }: Host) {
  if (target?.eventId) {
    return (
      <p className="tp-say tp-say-plain">正在编辑已有活动。可以继续补充信息，也可以手动修改。</p>
    );
  }
  const prompt = (
    <p className="tp-say tp-say-plain">
      <strong>说说想办什么活动，AI 会帮你起草。</strong>
      时间、地点和名额由你提供。也可以直接填表，先选活动类型和谁能来。
    </p>
  );
  if (!first) return prompt;
  return (
    <div className="host-intro">
      <div className="host-illustration">
        <SkyImage name="extra-puff" className="host-puff sky-float" />
        <Cloud pose="write" className="sky-float" />
        <SkyImage name="extra-puff" className="host-puff sky-float" />
      </div>
      {prompt}
    </div>
  );
}

function hostItems(current: Host): Item[] {
  const { thread, target } = current;
  const items = agentItems(thread.entries, "都不是？自己写一个");
  const note = target?.pending
    ? "请在活动预览里核对这次修改，确认或放弃后再手动编辑。"
    : target?.published
      ? "这场活动已发布。AI 的修改须在活动预览中确认后才会生效。"
      : target?.eventId && !thread.busy
        ? "打开活动预览查看海报。创建者可在管理页发布，现场板块可以稍后再配。"
        : "";
  return [
    { id: -1, from: "block", node: hostPrompt(current) },
    ...items,
    ...(note
      ? [{ id: -2, from: "block" as const, node: <p className="tp-resources-empty">{note}</p> }]
      : []),
  ];
}

function HostSession({ account }: { account: string | null }) {
  const current = useHostThread(account);
  const { thread, first, refreshKey, setPreview } = current;
  const panel = thread.conversationId ? (
    <EventCanvas
      conversationId={thread.conversationId}
      refreshKey={refreshKey}
      onTarget={setPreview}
    />
  ) : (
    <p className="tp-resources-empty">正在准备…</p>
  );
  return (
    <AgentView thread={thread}>
      <Shell current="events" panelTitle="活动预览" panel={panel}>
        <Thread
          title="和 AI 一起办活动"
          skyPose="write"
          top={hostActions(current)}
          items={hostItems(current)}
          placeholder="比如：周末在杭州办一场智能硬件黑客松"
          busy={thread.busy || !thread.conversationId}
          onSend={(text) => void thread.send(text)}
          phrases={first ? IDEAS : undefined}
        />
      </Shell>
    </AgentView>
  );
}

export function HostChat() {
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account.id : null;
  return <HostSession key={account} account={account} />;
}
