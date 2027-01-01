"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { returnToCards } from "@jiaoji/feature-discovery/find-handoff";
import { api } from "@jiaoji/api-client";
import { eventPhase, goLogin } from "@jiaoji/web-kit/lib/session";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { useAssistant } from "@/lib/assistant-thread";
import { beginProfile } from "@/lib/assistant-return";
import type { AssistantScope } from "@/lib/assistant-session";
import {
  availability,
  entryOptions,
  profilePath,
  nextCheck,
  type Venue,
} from "@/app/(product)/find/direction";
import { AgentView, agentItems } from "./agent-view";
import { Say, Thread, type Item } from "./thread";
import { FindScene, searching, useFindBridge } from "./find-scene";
import { findEntry } from "./find-search";
import { FindPlanet } from "./find-planet";
import { useFindViewport } from "./find-keyboard";
import "./find-states.css";
import "./conversation-sky.css";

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
        <strong>这场活动暂未开放活动助手。</strong>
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

function activityGreeting({ event, scope }: Ready, home: Venue, over: boolean): Item {
  const locked = !over && availability(home, "people") === "locked";
  const text = over
    ? `「${event.title}」已结束，只能回顾仍可查看的对话。`
    : locked
      ? "活动的事现在就能问我。发布画像后，就能找人、看画像和能力图。"
      : `关于「${event.title}」，你想了解哪些活动安排？`;
  return {
    id: -1,
    from: "ai",
    node: (
      <>
        <Say text={text} />
        {locked && (
          <a
            className="tp-ghost find-publish"
            href={profilePath(scope.eventId)}
            onClick={() => beginProfile(scope)}
          >
            去做画像
          </a>
        )}
        {over && availability(home, "people", true) === "recommendations" && (
          <a className="tp-ghost" href={`/discover?event=${scope.eventId}&via=history`}>
            查看推荐记录
          </a>
        )}
        {over && (
          <a className="tp-ghost" href="/events">
            查看活动
          </a>
        )}
      </>
    ),
  };
}
function activityTop(page: Ready, assistant: Assistant) {
  const busy = !!page.question;
  return (
    <>
      {page.rosterError && (
        <button
          type="button"
          className="tp-ghost"
          disabled={busy}
          onClick={() => void assistant.load()}
        >
          重新找人
        </button>
      )}
      {page.thread.entries.length > 0 && (
        <button type="button" className="tp-ghost" disabled={busy} onClick={assistant.reset}>
          重新聊
        </button>
      )}
    </>
  );
}

function activityConversation(page: Ready, assistant: Assistant, home: Venue, over: boolean) {
  const { thread, question } = page;
  const greeting = activityGreeting(page, home, over);
  const submit = (value: string) =>
    over ? Promise.resolve() : assistant.send(hideContacts(value));
  const entries = agentItems(thread.entries);
  if (question) entries.push({ id: -2, from: "me", node: <p>{question}</p> }, searching);
  const busy = !!question;
  return (
    <AgentView thread={{ busy, round: thread.round, send: submit }}>
      <Thread
        title="活动助手"
        skyPose="find"
        top={!over && activityTop(page, assistant)}
        items={[greeting, ...rosterNotice(page.rosterError, over), ...entries]}
        placeholder="想了解什么活动安排？"
        busy={busy}
        readOnly={over}
        onSend={submit}
      />
    </AgentView>
  );
}

function rosterNotice(message: string | undefined, over: boolean): Item[] {
  if (!message || over) return [];
  return [
    {
      id: -3,
      from: "ai",
      node: (
        <p className="tp-say tp-say-plain" role="status">
          {message}活动安排仍然可以问我。
        </p>
      ),
    },
  ];
}

type EntryProps = { expected?: string; route: ReturnType<typeof findEntry> };
function content(
  page: Ready,
  assistant: Assistant,
  home: Venue,
  over: boolean,
  route: ReturnType<typeof useFindBridge>,
) {
  if (page.scope.purpose === "activity") return activityConversation(page, assistant, home, over);
  return <FindScene page={page} assistant={assistant} home={home} route={route} />;
}

function confirmedScope(page: Assistant["page"], home: Venue | null | undefined) {
  if (!home || !("scope" in page) || page.scope?.eventId !== home.event_id) return;
  return page.scope;
}

function PlanetEntry(props: React.ComponentProps<typeof FindPlanet>) {
  const stage = useFindViewport();
  return (
    <div ref={stage} className="find-stage sky-surface" data-mode="planet">
      <FindPlanet {...props} />
    </div>
  );
}

export function FindLanding() {
  return (
    <Shell current="find" headerTitle="活动助手">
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
      back={
        home && !home.ended && home.recommend?.state === "available"
          ? returnToCards(home.event_id)
          : undefined
      }
      notice={checking ? undefined : prompt(assistant, home, check)}
    />
  );
}
function AssistantChat({ expected, route }: EntryProps) {
  const assistant = useAssistant(expected);
  const bridge = useFindBridge(route);
  const { page } = assistant;
  const home = useVenue(assistant);
  const purpose = ("scope" in page && page.scope?.purpose) || "people";
  const check = availability(
    home,
    purpose,
    page.state === "ready" && eventPhase(page.event) === "ended",
  );
  const key = page.state === "ready" ? page.scope.userId + page.scope.eventId : page.state;
  const canRead = check === "open" || check === "history";
  const selected = confirmedScope(page, home);
  return (
    <Shell key={key} current="find" headerTitle="活动助手" assistant={selected}>
      {page.state === "ready" && home && canRead
        ? content(page, assistant, home, check === "history", bridge)
        : peopleNotice(assistant, home, check)}
    </Shell>
  );
}

export function FindChat() {
  const query = useSearchParams();
  const options = entryOptions(query);
  const route = findEntry(query);
  return (
    <AssistantChat
      key={[options.expected, route.discover, route.transfer].join(":")}
      route={route}
      {...options}
    />
  );
}
