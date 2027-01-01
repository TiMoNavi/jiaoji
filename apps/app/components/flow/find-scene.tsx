"use client";

import { useState, useEffect, useEffectEvent, useRef } from "react";
import { Globe2 } from "lucide-react";
import { CloudState } from "@jiaoji/web-kit/sky";
import { useReducedMotion } from "motion/react";
import { consumeFind, returnToCards } from "@jiaoji/feature-discovery/find-handoff";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import type { useAssistant } from "@/lib/assistant-thread";
import { startTurn } from "@/lib/assistant-reply";
import type { Venue } from "@/app/(product)/find/direction";
import { AgentView, agentItems } from "./agent-view";
import { Thread, type Item } from "./thread";
import { openingLine, previousCards, type findEntry, type FindReturn } from "./find-search";
import { useFindViewport } from "./find-keyboard";
import { FindPlanet, ToCards } from "./find-planet";
import { usePlanetRoster, type PlanetBatch } from "./find-roster";

type Assistant = ReturnType<typeof useAssistant>;
type Ready = Extract<Assistant["page"], { state: "ready" }>;
type SceneProps = {
  page: Ready;
  assistant: Assistant;
  home: Venue;
  route: ReturnType<typeof useFindBridge>;
};
type Mode = "planet" | "leaving" | "chat";

type LastView = { userId: string; eventId: string; mode: "chat" | "planet" };

/** 重新核验会卸载原对话。只保留视图、返回路径和用于复核的编号，不留人名、照片或原句。 */
export function useFindBridge(entry: ReturnType<typeof findEntry>) {
  const [saved, remember] = useState<FindReturn>();
  const batch = useRef<PlanetBatch | undefined>(undefined);
  const [view, saveView] = useState<LastView>();
  return { ...entry, saved, remember, batch, view, saveView };
}

function initialMode(
  { scope, thread }: Ready,
  route: SceneProps["route"],
  previous?: string,
): Mode {
  if (!thread.entries.length) return "planet";
  const { view } = route;
  if (view?.eventId === scope.eventId && view.userId === scope.userId) return view.mode;
  return route.discover && !previous ? "planet" : "chat";
}

function useScene({ page, assistant, route }: SceneProps) {
  const { eventId, userId } = page.scope;
  const previous = previousCards(route.saved, userId, eventId, route.transfer);
  const token = previous ? null : route.transfer;
  const [mode, setMode] = useState(() => initialMode(page, route, previous));
  const save = route.saveView;
  useEffect(() => {
    if (mode !== "leaving") save({ userId, eventId, mode });
  }, [mode, save, userId, eventId]);
  const back = previous ?? returnToCards(eventId);
  const [retry, setRetry] = useState(false);
  function ask(text: string) {
    if (mode !== "planet" || page.question || !text.trim()) return;
    setRetry(false);
    setMode(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "chat" : "leaving");
    void assistant.send(hideContacts(text));
  }
  useTransfer(route, page, token, ask, () => setRetry(true));
  useEffect(() => {
    if (mode !== "leaving") return;
    const fade = window.setTimeout(() => setMode("chat"), 420);
    return () => window.clearTimeout(fade);
  }, [mode]);
  const waiting = !!token && !retry;
  const roster = usePlanetRoster(
    page.scope,
    page.thread.conversationId,
    route.batch,
    mode === "planet" && !waiting,
    mode === "leaving",
  );
  return { mode, setMode, ask, back, retry, ...roster };
}

function useTransfer(
  route: SceneProps["route"],
  page: Ready,
  token: string | null,
  ask: (text: string) => void,
  retry: () => void,
) {
  const { eventId, userId } = page.scope;
  const receive = useEffectEvent((id: string) => {
    const incoming = consumeFind(eventId, userId, id);
    if (!incoming) {
      retry();
      return;
    }
    route.remember({ eventId, userId, transfer: id, back: incoming.back });
    if (incoming.question) ask(incoming.question);
  });
  useEffect(() => {
    if (!token) return;
    // 在权限和当前身份核对完之后读一次，避免严格模式预挂载时消费。
    const pending = window.setTimeout(() => receive(token), 0);
    return () => window.clearTimeout(pending);
  }, [token, eventId, userId]);
}

type Show = { scene: ReturnType<typeof useScene> };
function FindTop({ page, assistant, scene }: SceneProps & Show) {
  return (
    <>
      <ToCards href={scene.back} />
      <button
        type="button"
        className="tp-ghost find-reopen"
        disabled={!!page.question}
        onClick={() => scene.setMode("planet")}
      >
        <Globe2 size={17} aria-hidden />
        回到星球
      </button>
      <button
        type="button"
        className="tp-ghost"
        disabled={!!page.question}
        onClick={assistant.reset}
      >
        重新聊
      </button>
    </>
  );
}

const welcome = (activity: boolean): Item => ({
  id: -1,
  from: "ai",
  node: <p className="tp-say tp-say-plain">{openingLine(false, activity)}</p>,
});

export const searching: Item = {
  id: -4,
  from: "block",
  node: (
    <CloudState compact pose="find" role="status">
      正在核对本场信息…
    </CloudState>
  ),
};

function FindThread(props: SceneProps & Show) {
  const { page, assistant } = props;
  const { scope, thread, question } = page;
  const submit = (text: string) => assistant.send(hideContacts(text));
  const instant = useReducedMotion() === true;
  const messages = question ? startTurn(thread, question).entries : thread.entries;
  const entries = agentItems(messages, undefined, {
    load: assistant.loadPerson,
    say: submit,
    eventId: scope.eventId,
    conversationId: thread.conversationId,
    userId: scope.userId,
    allowIntroduce: true,
  });
  if (question) entries.push(searching);
  // 第一轮从招呼、原话和第一张简卡开始读，避免长回复把人选卷出屏幕。
  const firstTurn = messages.filter((message) => message.kind === "me").length === 1;
  return (
    <AgentView thread={{ busy: !!question, round: thread.round, send: submit }}>
      <Thread
        title="活动助手"
        instant={instant}
        followLatest={!firstTurn}
        top={<FindTop {...props} />}
        items={[welcome(!!props.home.assistants?.activity), ...entries]}
        placeholder={props.home.assistants?.activity ? "问活动，或说说想找谁" : "说说你想找谁"}
        busy={!!question}
        onSend={submit}
      />
    </AgentView>
  );
}

function RosterError({ error, assistant }: { error: string; assistant: Assistant }) {
  return (
    <>
      <strong>{error}</strong>
      <button type="button" className="tp-ghost" onClick={() => void assistant.load()}>
        重新核对
      </button>
      <a className="tp-ghost" href="/events">
        查看活动
      </a>
    </>
  );
}

export function FindScene(props: SceneProps) {
  const scene = useScene(props);
  const stage = useFindViewport();
  const { page, assistant, home } = props;
  const { load } = assistant;
  const reason = scene.mode === "planet" && home.assistants?.activity ? scene.error : undefined;
  useEffect(() => {
    if (!reason || page.thread.entries.length || page.question) return;
    void load({ scope: page.scope, reason });
  }, [load, page, reason]);
  return (
    <div ref={stage} className="find-stage" data-mode={scene.mode}>
      {scene.mode === "chat" ? (
        <FindThread {...props} scene={scene} />
      ) : (
        <FindPlanet
          home={home}
          back={scene.back}
          onAsk={scene.ask}
          onHistory={() => scene.setMode("chat")}
          previous={!!page.thread.entries.length}
          leaving={scene.mode === "leaving"}
          question={page.question ?? ""}
          retry={scene.retry}
          roster={scene.roster}
          load={scene.load}
          invalidate={scene.invalidate}
          notice={scene.error && <RosterError error={scene.error} assistant={assistant} />}
        />
      )}
    </div>
  );
}
