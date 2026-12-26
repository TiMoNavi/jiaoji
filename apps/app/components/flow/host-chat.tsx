"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAgentThread } from "@/lib/agent";
import { goLogin, useSession } from "@jiaoji/web-kit/lib/session";
import { EventCanvas } from "@jiaoji/feature-event/event-canvas";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import { AgentView, agentItems } from "./agent-view";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { Say, Thread } from "./thread";

const IDEAS = [
  "周末在杭州办一场 AI 硬件黑客松，大概一百人",
  "想办一场小范围的产品经理读书会",
  "高校社团的春季技术分享，面向大一大二",
  "创业者和投资人的闭门茶话会，二十人左右",
];

function useHostThread() {
  const router = useRouter();
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account : null;
  const [refresh, setRefresh] = useState(0);
  const thread = useAgentThread("event", account?.id ?? null, {
    // 草稿有变化就让右边预览马上重新读
    onToolFinished: (tool) => tool.startsWith("event.") && setRefresh((n) => n + 1),
    onUnauthorized: () => goLogin("/organizer/new"),
  });
  const first = thread.entries.length === 0;
  useEffect(() => {
    if (!account || !thread.conversationId) return;
    try {
      const target = JSON.parse(localStorage.getItem("jiaoji-event-chat-target") ?? "null") as {
        eventId: string;
        conversationId: string;
        ask: string;
      } | null;
      if (target && target.conversationId === thread.conversationId) {
        localStorage.removeItem("jiaoji-event-chat-target");
        void thread.send(target.ask);
      }
    } catch {
      localStorage.removeItem("jiaoji-event-chat-target");
    }
  }, [account, thread.conversationId, thread.send]);
  return { router, thread, first, refresh };
}

function hostActions({ router, thread, first }: ReturnType<typeof useHostThread>) {
  return (
    <div className="tp-host-top">
      <button type="button" className="tp-ghost" onClick={() => router.push("/organizer/new/form")}>
        直接填表
      </button>
      {!first && (
        <button type="button" className="tp-ghost" disabled={thread.busy} onClick={thread.reset}>
          重新开始
        </button>
      )}
    </div>
  );
}

/**
 * 办活动：和 AI 一起聊着起草，右边实时预览活动主页和海报。发布、邀请码只能主办方在预览里点（AI 没有这些工具）。
 * 想直接填表的走 /organizer/new/form。
 */
export function HostChat() {
  const current = useHostThread();
  const { thread, first, refresh } = current;
  return (
    <AgentView thread={thread}>
      <Shell
        current="events"
        panelTitle="活动预览"
        panel={
          thread.conversationId ? (
            <EventCanvas conversationId={thread.conversationId} refreshKey={refresh} />
          ) : (
            <p className="tp-resources-empty">正在准备…</p>
          )
        }
      >
        <Thread
          title="和 AI 一起办活动"
          top={hostActions(current)}
          items={[
            {
              id: -1,
              from: "ai",
              node: (
                <Say text="嗨，说说你想办一场什么样的活动？一句话就行，我先起草，你再改。时间、地点、名额这些我只照你说的写，不会替你编。" />
              ),
            },
            ...agentItems(thread.entries, "都不是？自己写一个"),
          ]}
          placeholder="比如：周末在杭州办一场 AI 硬件黑客松"
          busy={thread.busy}
          onSend={(text) => void thread.send(text)}
          phrases={first ? IDEAS : undefined}
        />
      </Shell>
    </AgentView>
  );
}
