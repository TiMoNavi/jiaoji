"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { EventPeople } from "@jiaoji/schema";
import { eventPhase, goLogin } from "@jiaoji/web-kit/lib/session";
import { api } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";
import { useAssistant } from "@/lib/assistant-thread";
import { beginProfile } from "@/lib/assistant-return";
import type { Purpose } from "@/lib/assistant-session";
import { AgentView, agentItems } from "./agent-view";
import { Say, Thread, type Item } from "./thread";

const ASKS = [
  "我想找一个周末能一起熬夜做原型的后端",
  "想认识做过硬件的产品经理",
  "有没有人想一起组队",
  "想找人聊聊怎么路演",
];

type Assistant = ReturnType<typeof useAssistant>;
type Ready = Extract<Assistant["page"], { state: "ready" }>;

function switchEntry(purpose: Purpose) {
  return purpose === "people" ? (
    <a className="tp-ghost" href="/find?mode=activity">
      活动问答
    </a>
  ) : (
    <a className="tp-ghost" href="/find">
      帮我找人
    </a>
  );
}

function unavailable({ page, load, reset }: Assistant) {
  return (
    <>
      暂时无法确认这段对话的访问权限，已隐藏内容。
      <button type="button" className="tp-ghost" onClick={() => void load()}>
        重新核对
      </button>
      {page.state === "unavailable" && page.scope && (
        <button type="button" className="tp-ghost" onClick={reset}>
          重新聊
        </button>
      )}
    </>
  );
}

function prompt(assistant: Assistant) {
  const { page } = assistant;
  switch (page.state) {
    case "locked":
      return (
        <>
          请先完善并发布画像，再回来找人。{" "}
          <a className="tp-ghost" href="/chat?from=find" onClick={() => beginProfile(page.scope)}>
            去做画像
          </a>
        </>
      );
    case "missing":
      return (
        <>
          这场活动暂时无法访问。{" "}
          <a className="tp-ghost" href="/events">
            查看活动
          </a>
        </>
      );
    case "anonymous":
      return (
        <button type="button" className="tp-ghost" onClick={() => goLogin()}>
          登录后继续
        </button>
      );
    case "unavailable":
      return unavailable(assistant);
    default:
      return "正在核对本场权限…";
  }
}

function greeting({ event, scope }: Ready): Item {
  const text =
    eventPhase(event) === "ended"
      ? "这场活动已结束，只能回顾仍可查看的对话。"
      : scope.purpose === "activity"
        ? `关于「${event.title}」，你想了解哪些活动安排？`
        : `想在「${event.title}」里认识什么样的人？说说看，我帮你把条件理清楚。`;
  return { id: -1, from: "ai", node: <Say text={text} /> };
}

function conversation(page: Ready, { send, reset, loadPerson }: Assistant, title: string) {
  const { scope, thread, question, event } = page;
  const general = scope.purpose === "activity";
  const over = eventPhase(event) === "ended";
  const busy = !!question;
  const submit = (text: string) => (over ? Promise.resolve() : send(hideContacts(text)));
  const top = (
    <>
      {switchEntry(scope.purpose)}
      {!over && thread.entries.length > 0 && (
        <button type="button" className="tp-ghost" disabled={busy} onClick={reset}>
          重新聊
        </button>
      )}
    </>
  );
  const entries = agentItems(thread.entries, undefined, {
    load: loadPerson,
    say: submit,
  });
  if (question) entries.push({ id: -2, from: "me", node: <p>{question}</p> });
  return (
    <AgentView thread={{ busy, round: thread.round, send: submit }}>
      <Thread
        title={title}
        top={top}
        items={[greeting(page), ...entries]}
        placeholder={general ? "比如：下一场分享在哪里？" : "比如：找个周末能一起熬夜的后端"}
        busy={busy}
        readOnly={over}
        onSend={submit}
        phrases={!general && !entries.length ? ASKS : undefined}
      />
    </AgentView>
  );
}

function accessMessage(assistant: Assistant): Item {
  return {
    id: -1,
    from: "ai",
    node: (
      <p className="tp-say tp-say-plain" role="status">
        {prompt(assistant)}
      </p>
    ),
  };
}

function AssistantChat({ purpose, expected }: { purpose: Purpose; expected?: string }) {
  const assistant = useAssistant(purpose, expected);
  const { page } = assistant;
  const title = purpose === "people" ? "帮我找人" : "活动问答";
  const panel =
    page.state === "ready" && purpose === "people" && eventPhase(page.event) !== "ended" ? (
      <People key={page.scope.eventId} code={page.event.code} title={page.event.title} />
    ) : undefined;
  return (
    <Shell
      key={page.state === "ready" ? page.scope.userId + page.scope.eventId : page.state}
      current="find"
      headerTitle={title}
      panelTitle="现场的人"
      panel={panel}
    >
      {page.state === "ready" ? (
        conversation(page, assistant, title)
      ) : (
        <Thread
          readOnly
          title={title}
          top={switchEntry(purpose)}
          placeholder=""
          onSend={() => {}}
          items={[accessMessage(assistant)]}
        />
      )}
    </Shell>
  );
}

export function FindChat() {
  const query = useSearchParams();
  const events = query.getAll("event");
  const expected = events.length > 1 ? "" : events.at(0);
  const purpose =
    expected === undefined && query.getAll("mode").length === 1 && query.get("mode") === "activity"
      ? "activity"
      : "people";
  return <AssistantChat key={purpose + ":" + expected} purpose={purpose} expected={expected} />;
}

function useRoster(code: string | null) {
  const [data, setData] = useState<EventPeople | null | undefined>(undefined);

  useEffect(() => {
    if (!code) return setData(null);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    api<EventPeople>(`/invites/${encodeURIComponent(code)}/people`, "GET", undefined, signal).then(
      (next) => {
        if (!controller.signal.aborted) setData(next);
      },
      () => {
        if (!controller.signal.aborted) setData(null);
      },
    );
    return () => controller.abort();
  }, [code]);
  return data;
}

/** 这场活动的参加者。看不看得到、看到谁，都由接口按主办方的设置和你的身份决定 */
function People({ code, title }: { code: string | null; title?: string }) {
  const data = useRoster(code);
  if (data === undefined) return <p className="tp-resources-empty">正在看现场有谁…</p>;
  if (!code || !data) return <p className="tp-resources-empty">暂时无法读取名单，请刷新后重试。</p>;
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
