"use client";

import { useEffect, useMemo, useState } from "react";
import type { EventPeople } from "@jiaoji/schema";
import { useAgentThread } from "@/lib/agent";
import { eventPhase, findableEvent, goLogin, useSession } from "@jiaoji/web-kit/lib/session";
import { api } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { AgentView, agentItems } from "./agent-view";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { Say, Thread, type Item } from "./thread";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";

const ASKS = [
  "我想找一个周末能一起熬夜做原型的后端",
  "想认识做过硬件的产品经理",
  "有没有人想一起组队",
  "想找人聊聊怎么路演",
];

function useFindThread() {
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account : null;
  const event = session.state === "signed-in" ? findableEvent(session.events) : null;
  const over = event ? eventPhase(event) === "ended" : false;
  const thread = useAgentThread("people", account?.id ?? null, {
    onUnauthorized: () => goLogin("/find"),
  });
  const { conversationId, send } = thread;
  const items = useMemo(
    () =>
      agentItems(thread.entries, undefined, {
        conversationId,
        say: (text) => void send(hideContacts(text)),
      }),
    [thread.entries, conversationId, send],
  );
  const first = thread.entries.length === 0;
  return { thread, event, over, items, first };
}

function greeting({ event, over }: ReturnType<typeof useFindThread>): Item {
  return {
    id: -1,
    from: "ai",
    node: (
      <Say
        text={
          event
            ? `想在「${event.title}」里认识什么样的人？${over ? "活动已经结束，不过大家的画像还在，照样可以找。" : ""}说说看，我帮你把条件理清楚。`
            : "还没加入活动。拿到邀请码加入之后，我再帮你找人。"
        }
      />
    ),
  };
}

/**
 * 帮我找人：和 AI 聊想认识什么样的人，AI 通过 LibreChat 回话。
 * AI 通过推荐服务（match.*）读本场已发布、并同意被推荐的成员，按你此刻的需要推理“谁能帮上忙”；
 * 不会编造现场没有的人，也读不到联系方式。
 * 右边是这场活动真实的参加者名单（按主办方设置的可见范围）。
 */
export function FindChat() {
  const current = useFindThread();
  const { thread, event, items, first } = current;
  return (
    <AgentView thread={thread}>
      <Shell
        current="find"
        panelTitle={event ? "现场的人" : "现场"}
        panel={<People code={event?.code ?? null} title={event?.title} />}
      >
        <Thread
          title="帮我找人"
          top={
            !first && (
              <button
                type="button"
                className="tp-ghost"
                disabled={thread.busy}
                onClick={thread.reset}
              >
                重新聊
              </button>
            )
          }
          items={[greeting(current), ...items]}
          placeholder="比如：找个周末能一起熬夜的后端"
          busy={thread.busy}
          onSend={(text) => void thread.send(hideContacts(text))}
          phrases={first && event ? ASKS : undefined}
        />
      </Shell>
    </AgentView>
  );
}

/** 这场活动的参加者。看不看得到、看到谁，都由接口按主办方的设置和你的身份决定 */
function People({ code, title }: { code: string | null; title?: string }) {
  const [data, setData] = useState<EventPeople | null | undefined>(undefined);

  useEffect(() => {
    if (!code) return setData(null);
    api<EventPeople>(`/invites/${encodeURIComponent(code)}/people`).then(setData, () =>
      setData(null),
    );
  }, [code]);

  if (data === undefined) return <p className="tp-resources-empty">正在看现场有谁…</p>;
  if (!code || !data)
    return <p className="tp-resources-empty">加入一场活动后，这里会列出现场的人。</p>;
  if (!data.visible)
    return (
      <p className="tp-resources-empty">
        「{title}」已有 {data.total} 人报名。主办方没有开放名单，不过你可以直接告诉 AI
        想找谁，它会按你的需要在场内帮你找。
      </p>
    );
  return (
    <div className="tp-people">
      <p className="tp-people-note">共 {data.total} 人报名，名单按入场顺序列出。</p>
      <ul>
        {data.items.map((person, index) => (
          <li key={`${person.display_name}-${index}`}>
            <b style={avatarStyle(person.display_name)} aria-hidden="true">
              {avatarText(person.display_name)}
            </b>
            <span>
              {person.display_name}
              {!person.has_profile && <ProfileStatusMark />}
              {person.role === "organizer" && <small>主办方</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
