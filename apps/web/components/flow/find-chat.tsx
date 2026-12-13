"use client";

import { useEffect, useMemo, useState } from "react";
import type { EventPeople } from "@jiaoji/schema";
import { useAgentThread } from "@/lib/agent";
import { currentEvent, goLogin, useSession } from "@/lib/session";
import { api } from "@/src/modules/event/api";
import { avatarStyle, avatarText } from "@/src/modules/event/avatar";
import { AgentView, agentItems } from "./agent-view";
import { hideContacts } from "./store";
import { Say, Thread } from "./thread";
import { Shell } from "./shell";

const ASKS = ["我想找一个周末能一起熬夜做原型的后端", "想认识做过硬件的产品经理", "有没有人想一起组队", "想找人聊聊怎么路演"];

/**
 * 帮我找人：和 AI 聊想认识什么样的人，AI 通过 LibreChat 回话。
 * 推荐服务还没接，AI 不知道现场有谁，只帮你把“想找谁”说清楚，不会编造具体的人。
 * 右边是这场活动真实的参加者名单（按主办方设置的可见范围）。
 */
export function FindChat() {
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account : null;
  const event = session.state === "signed-in" ? currentEvent(session.events) : null;
  const thread = useAgentThread("people", account?.id ?? null, { onUnauthorized: () => goLogin("/find") });
  const { conversationId, send } = thread;
  const items = useMemo(
    () => agentItems(thread.entries, undefined, { conversationId, say: (text) => void send(hideContacts(text)) }),
    [thread.entries, conversationId, send],
  );
  const first = thread.entries.length === 0;

  return (
    <AgentView thread={thread}>
      <Shell current="find" panelTitle={event ? "现场的人" : "现场"} panel={<People code={event?.code ?? null} title={event?.title} />}>
        <Thread
          title="帮我找人"
          top={
            !first && (
              <button type="button" className="tp-ghost" disabled={thread.busy} onClick={thread.reset}>
                重新聊
              </button>
            )
          }
          items={[
            {
              id: -1,
              from: "ai",
              node: <Say text={event ? `想在「${event.title}」里认识什么样的人？说说看，我帮你把条件理清楚。` : "还没加入活动。拿到邀请码加入之后，我再帮你找人。"} />,
            },
            ...items,
          ]}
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
    api<EventPeople>(`/invites/${encodeURIComponent(code)}/people`).then(setData, () => setData(null));
  }, [code]);

  if (data === undefined) return <p className="tp-resources-empty">正在看现场有谁…</p>;
  if (!code || !data) return <p className="tp-resources-empty">加入一场活动后，这里会列出现场的人。</p>;
  if (!data.visible)
    return (
      <p className="tp-resources-empty">
        「{title}」已有 {data.total} 人报名。主办方没有开放名单，推荐功能接入后，AI 会按你的需要帮你找。
      </p>
    );
  return (
    <div className="tp-people">
      <p className="tp-people-note">共 {data.total} 人。推荐功能还没接入，这里先按入场顺序列出。</p>
      <ul>
        {data.items.map((person, index) => (
          <li key={`${person.display_name}-${index}`}>
            <b style={avatarStyle(person.display_name)} aria-hidden="true">
              {avatarText(person.display_name)}
            </b>
            <span>
              {person.display_name}
              {person.role === "organizer" && <small>主办方</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
