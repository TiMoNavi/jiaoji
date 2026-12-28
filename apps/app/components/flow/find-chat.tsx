"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { returnToCards } from "@jiaoji/feature-discovery/find-handoff";
import { api } from "@jiaoji/api-client";
import { eventPhase, goLogin } from "@jiaoji/web-kit/lib/session";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { useAssistant } from "@/lib/assistant-thread";
import { beginProfile } from "@/lib/assistant-return";
import type { AssistantScope, Purpose } from "@/lib/assistant-session";
import {
  availability,
  entryOptions,
  profilePath,
  switchPath,
  nextCheck,
  type Venue,
} from "@/app/(product)/find/direction";
import { AgentView, agentItems } from "./agent-view";
import { Say, Thread, type Item } from "./thread";
import { FindScene, useFindBridge } from "./find-scene";
import { findEntry } from "./find-search";
import { FindPlanet } from "./find-planet";
import { useFindViewport } from "./find-keyboard";
import "./find-states.css";

type Assistant = ReturnType<typeof useAssistant>;
type Ready = Extract<Assistant["page"], { state: "ready" }>;
type Check = ReturnType<typeof availability>;

function useVenue({ page, load }: Assistant) {
  const scope = "scope" in page ? page.scope : undefined;
  const explicit = page.state === "ready" ? page.home : undefined;
  const [result, setResult] = useState<{ scope: AssistantScope; home: Venue | null }>();
  useEffect(() => {
    if (!scope || explicit) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    const finish = (home: Venue | null) => {
      if (!controller.signal.aborted) setResult({ scope, home });
    };
    api<Venue>(`/events/${scope.eventId}/home`, "GET", undefined, signal).then(
      (data) => finish(data?.event_id === scope.eventId ? data : null),
      () => finish(null),
    );
    return () => controller.abort();
  }, [scope, explicit]);
  const home = explicit ?? (result && result.scope === scope ? result.home : undefined);
  useEffect(() => {
    if (!home || home.ended) return;
    const wait = nextCheck(home);
    if (!wait) return;
    const timer = window.setTimeout(() => void load(), wait + 100);
    return () => window.clearTimeout(timer);
  }, [home, load]);
  return home;
}

function switchEntry(purpose: Purpose, home?: Venue | null) {
  if (!home || home.ended) return null;
  const other = purpose === "people" ? "activity" : "people";
  if (!["open", "locked"].includes(availability(home, other))) return null;
  const label = other === "activity" ? "活动问答" : "帮我找人";
  return (
    <a
      className="tp-ghost find-switch"
      href={switchPath(purpose, home.event_id)}
      aria-label={label}
      title={label}
    >
      <MessagesSquare aria-hidden size={18} />
      <span>{label}</span>
    </a>
  );
}

function unavailable({ page, load, reset }: Assistant, canRestart: boolean) {
  return (
    <>
      <strong>暂时无法确认这段对话的访问权限，已隐藏内容。</strong>
      <button type="button" className="tp-ghost" onClick={() => void load()}>
        重新核对
      </button>
      {canRestart && page.state === "unavailable" && page.scope && (
        <button type="button" className="tp-ghost" onClick={reset}>
          重新聊
        </button>
      )}
      <a className="tp-ghost" href="/events">
        查看活动
      </a>
    </>
  );
}

function makeProfile(scope: AssistantScope, draft: boolean) {
  return (
    <>
      <strong>{draft ? "继续完善你的画像" : "先让大家认识你"}</strong>
      <span>
        请先完善并发布画像。发布后会回到这里，帮你找合适的人。其他已开放的活动功能照常可用。
      </span>
      <a className="tp-ghost" href={profilePath(scope.eventId)} onClick={() => beginProfile(scope)}>
        {draft ? "继续做画像" : "去做画像"}
      </a>
    </>
  );
}

function afterEvent(eventId: string) {
  return (
    <>
      <strong>活动已结束，找人对话已关闭。</strong>
      <span>你可以查看仍获授权的推荐。</span>
      <a className="tp-ghost" href={`/discover?event=${eventId}&via=history`}>
        查看推荐记录
      </a>
      <a className="tp-ghost" href={switchPath("people", eventId)}>
        回看活动问答
      </a>
    </>
  );
}

function prompt(assistant: Assistant, home: Venue | null | undefined, check: Check) {
  const { page } = assistant;
  if (page.state === "missing")
    return (
      <>
        <strong>这场活动暂时无法访问。</strong>
        <a className="tp-ghost" href="/events">
          查看活动
        </a>
      </>
    );
  if (page.state === "anonymous")
    return (
      <button type="button" className="tp-ghost" onClick={() => goLogin()}>
        登录后继续
      </button>
    );
  const scope = "scope" in page ? page.scope : undefined;
  if (page.state === "unavailable" && !scope) return unavailable(assistant, false);
  if (check === "checking" || !scope) return "正在核对本场权限…";
  if (check === "recommendations") return afterEvent(scope.eventId);
  if (check === "closed")
    return (
      <>
        <strong>这场活动暂未开放{scope.purpose === "people" ? "对话找人" : "活动问答"}。</strong>
        {scope.purpose === "people" && !home?.ended && home?.recommend?.state === "available" && (
          <a className="tp-ghost" href={`/discover?event=${scope.eventId}&via=discover`}>
            看推荐
          </a>
        )}
        <a className="tp-ghost" href="/events">
          查看活动
        </a>
      </>
    );
  if (check === "locked") return makeProfile(scope, home?.profile?.state === "draft");
  return unavailable(assistant, check === "open");
}

function activityGreeting({ event }: Ready, over: boolean): Item {
  const text = over
    ? `「${event.title}」已结束，只能回顾仍可查看的对话。`
    : `关于「${event.title}」，你想了解哪些活动安排？`;
  return {
    id: -1,
    from: "ai",
    node: (
      <>
        <Say text={text} />
        {over && (
          <a className="tp-ghost" href="/events">
            查看活动
          </a>
        )}
      </>
    ),
  };
}
function activityConversation(page: Ready, assistant: Assistant, home: Venue, over: boolean) {
  const { scope, thread, question } = page;
  const greeting = activityGreeting(page, over);
  const submit = (value: string) =>
    over ? Promise.resolve() : assistant.send(hideContacts(value));
  const entries = agentItems(thread.entries);
  if (question) entries.push({ id: -2, from: "me", node: <p>{question}</p> });
  const busy = !!question;
  const top = !over && (
    <>
      {switchEntry(scope.purpose, home)}
      {thread.entries.length > 0 && (
        <button type="button" className="tp-ghost" disabled={busy} onClick={assistant.reset}>
          重新聊
        </button>
      )}
    </>
  );
  return (
    <AgentView thread={{ busy, round: thread.round, send: submit }}>
      <Thread
        title="活动问答"
        top={top}
        items={[greeting, ...entries]}
        placeholder="比如，下一场分享在哪里？"
        busy={busy}
        readOnly={over}
        onSend={submit}
      />
    </AgentView>
  );
}

type EntryProps = { purpose: Purpose; expected?: string; route: ReturnType<typeof findEntry> };
function content(
  page: Ready,
  assistant: Assistant,
  home: Venue,
  over: boolean,
  route: ReturnType<typeof useFindBridge>,
) {
  if (page.scope.purpose === "activity") return activityConversation(page, assistant, home, over);
  return (
    <FindScene
      page={page}
      assistant={assistant}
      home={home}
      route={route}
      other={switchEntry("people", home)}
    />
  );
}

function confirmedScope(page: Assistant["page"], home: Venue | null | undefined) {
  if (!home || !("scope" in page) || page.scope?.eventId !== home.event_id) return;
  return page.scope;
}

function PlanetEntry(props: React.ComponentProps<typeof FindPlanet>) {
  const stage = useFindViewport();
  return (
    <div ref={stage} className="find-stage" data-mode="planet">
      <FindPlanet {...props} />
    </div>
  );
}

export function FindLanding() {
  return (
    <Shell current="find" headerTitle="帮我找人">
      <PlanetEntry />
    </Shell>
  );
}

function peopleNotice(assistant: Assistant, home: ReturnType<typeof useVenue>, check: Check) {
  const page = assistant.page;
  const checking =
    page.state === "checking" || (check === "checking" && "scope" in page && !!page.scope);
  return (
    <PlanetEntry
      other={switchEntry("people", home)}
      back={
        home && !home.ended && home.recommend?.state === "available"
          ? returnToCards(home.event_id)
          : undefined
      }
      notice={checking ? undefined : prompt(assistant, home, check)}
    />
  );
}
function notice(
  assistant: Assistant,
  home: ReturnType<typeof useVenue>,
  purpose: Purpose,
  title: string,
  check: Check,
) {
  if (purpose === "people") return peopleNotice(assistant, home, check);
  return (
    <Thread
      readOnly
      title={title}
      top={switchEntry(purpose, home)}
      placeholder=""
      onSend={() => {}}
      items={[
        {
          id: -1,
          from: "ai",
          node: (
            <p className="tp-say tp-say-plain find-notice" role="status">
              {prompt(assistant, home, check)}
            </p>
          ),
        },
      ]}
    />
  );
}

function AssistantChat({ purpose, expected, route }: EntryProps) {
  const assistant = useAssistant(purpose, expected);
  const bridge = useFindBridge(route);
  const { page } = assistant;
  const home = useVenue(assistant);
  const title = purpose === "people" ? "帮我找人" : "活动问答";
  const check = availability(
    home,
    purpose,
    page.state === "ready" && eventPhase(page.event) === "ended",
  );
  const key = page.state === "ready" ? page.scope.userId + page.scope.eventId : page.state;
  const canRead = check === "open" || check === "history";
  const selected = confirmedScope(page, home);
  return (
    <Shell key={key} current="find" headerTitle={title} assistant={selected}>
      {page.state === "ready" && home && canRead
        ? content(page, assistant, home, check === "history", bridge)
        : notice(assistant, home, purpose, title, check)}
    </Shell>
  );
}

export function FindChat() {
  const query = useSearchParams();
  const options = entryOptions(query);
  const route = findEntry(query);
  return (
    <AssistantChat
      key={[options.purpose, options.expected, route.discover, route.transfer].join(":")}
      route={route}
      {...options}
    />
  );
}
