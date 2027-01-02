"use client";

import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUp, History, UsersRound } from "lucide-react";
import { findBlock, type PlanetPeople } from "@jiaoji/schema";
import { SearchGlobe } from "@jiaoji/feature-event/people-orb";
import { PersonDetailDialog } from "@jiaoji/feature-discovery/people-cards";
import { Cloud } from "@jiaoji/web-kit/sky";
import {
  activeDirection,
  canFindForTeam,
  type Home,
  type Venue,
} from "@/app/(product)/find/direction";
import { openingLine } from "./find-search";
import type { usePlanetRoster } from "./find-roster";
import "@jiaoji/feature-event/people.css";
import "./find-planet.css";
import "./find-responsive.css";

type PlanetProps = {
  home?: Home & { poster: Pick<Venue["poster"], "title">; assistants?: Venue["assistants"] };
  back?: string;
  onAsk?: (text: string) => void;
  onHistory?: () => void;
  previous?: boolean;
  leaving?: boolean;
  question?: string;
  retry?: boolean;
  notice?: ReactNode;
  roster?: PlanetPeople;
  load?: ReturnType<typeof usePlanetRoster>["load"];
  invalidate?: () => void;
};

export function ToCards({ href }: { href: string }) {
  return (
    <a className="tp-ghost find-back" href={href} aria-label="回到刷卡片">
      <ArrowLeft aria-hidden size={18} />
      <span>回到刷卡片</span>
    </a>
  );
}

function Direction({ home }: PlanetProps) {
  const phase = activeDirection(home);
  if (!home) return <div />;
  const label = [home.poster.title, phase?.label, phase?.goal].filter(Boolean).join(" · ");
  return (
    <section className="find-direction" aria-label="本场找人" title={label}>
      <strong>{home.poster.title}</strong>
      {phase && (
        <p>
          <span>{phase.label}</span>
          <small>{phase.goal}</small>
        </p>
      )}
    </section>
  );
}

function PlanetTop({ home, previous, back, onHistory, leaving }: PlanetProps) {
  return (
    <header className="tp-chat-top find-toolbar">
      {back && <ToCards href={back} />}
      <h1>活动助手</h1>
      <Direction home={home} />
      {home && canFindForTeam(home) && (
        <a
          className="tp-ghost"
          href={"/discover?event=" + home.event_id + "&via=team"}
          aria-label="为队伍找人"
          title="为队伍找人"
        >
          <UsersRound aria-hidden size={18} />
          <span>为队伍找人</span>
        </a>
      )}
      {previous && (
        <button
          type="button"
          className="tp-ghost"
          disabled={leaving}
          onClick={onHistory}
          aria-label="继续对话"
          title="继续对话"
        >
          <History size={18} aria-hidden />
          <span>继续对话</span>
        </button>
      )}
    </header>
  );
}

type Picked = { key: string; draft?: { draft_id: string; note: string } };
type Control = { compact: boolean; setCompact: (value: boolean) => void };

function PlanetSky(props: PlanetProps & Control) {
  const { roster, compact, setCompact, leaving } = props;
  const [selection, select] = useState<Picked>();
  return (
    <div className="find-sky">
      <div className="find-orbit" inert={compact || leaving}>
        <SearchGlobe
          eventId={roster?.event_id}
          people={roster?.items ?? []}
          hiddenList={roster?.visible === false}
          onSelect={(person) => select({ key: person.recommendation_id })}
        />
      </div>
      {compact && (
        <button
          type="button"
          className="find-expand"
          aria-label="放大星球"
          onClick={() => setCompact(false)}
        />
      )}
      <PlanetProfile {...props} selection={selection} select={select} />
    </div>
  );
}

type Selection = { selection?: Picked; select: (item?: Picked) => void };
function PlanetProfile({ roster, load, invalidate, selection, select }: PlanetProps & Selection) {
  const active = roster?.items.find((row) => row.recommendation_id === selection?.key);
  if (!roster || !load || !active || !selection) return null;
  return (
    <PersonDetailDialog
      eventId={roster.event_id}
      returnLabel="回到星球"
      person={{
        id: active.id,
        recommendation_id: selection.key,
        name: active.display_name,
        tagline: "",
        tags: [],
      }}
      introDraft={selection.draft}
      load={load}
      onUnavailable={invalidate}
      actions={{
        introduce: (person) =>
          select({ key: selection.key, draft: { draft_id: person.id, note: "" } }),
      }}
      onClose={() => select(undefined)}
    />
  );
}

function caption(roster?: PlanetPeople) {
  if (!roster) return;
  if (!roster.visible) return "主办方未向你开放本场名单，星球只显示光点。";
  if (roster.paused) return "暂时无法确认推荐设置，请稍后再试。";
  if (!roster.items.length) return "暂时没有适合展示的成员，试试说说你想找谁。";
  return "拖动星球，点头像或名字看完整画像。";
}

const examples = ["会做供电的人", "能一起路演的人", "懂外壳结构的人"];
function Greeting({ previous, leaving, retry, onAsk, roster, home }: PlanetProps) {
  const hasSessions =
    home?.assistants?.activity &&
    home.slots.some(
      ({ kind, status }) =>
        findBlock(kind)?.provides.includes("sessions") &&
        ["available", "completed"].includes(status),
    );
  const prompts = hasSessions ? ["下个环节几点？", ...examples.slice(1)] : examples;
  return (
    <>
      <div className="tp-msg find-hello" data-from="ai">
        <Cloud pose="find" className="tp-avatar sky-float" />
        <div className="tp-msg-body">
          <p className="tp-say tp-say-plain">
            {openingLine(!!previous, !!home?.assistants?.activity)}
          </p>
          {retry && <p role="status">没能接上刚才的问题，请再说一遍。</p>}
        </div>
      </div>
      <div className="find-prompts" role="group" aria-label="试试这样问">
        {prompts.map((example) => (
          <button
            key={example}
            type="button"
            disabled={leaving || !roster || !onAsk}
            onClick={() => roster && !leaving && onAsk?.(example)}
          >
            {example}
          </button>
        ))}
      </div>
    </>
  );
}

function SearchForm({ onAsk, roster, leaving, question, setCompact, home }: PlanetProps & Control) {
  const [draft, setDraft] = useState("");
  const blocked = leaving || !roster || !onAsk;
  return (
    <form
      className="find-question"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim() && !blocked) onAsk(draft.trim());
      }}
    >
      <input
        type="text"
        aria-label="输入框"
        placeholder={home?.assistants?.activity ? "问活动，或说说想找谁" : "比如：会做供电的人"}
        enterKeyHint="search"
        autoComplete="off"
        disabled={blocked}
        value={question || draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setCompact(true)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing && event.key === "Enter") event.preventDefault();
          if (!event.nativeEvent.isComposing && event.key === "Escape") {
            event.currentTarget.blur();
            setCompact(false);
          }
        }}
      />
      <button type="submit" aria-label="发送" disabled={!draft.trim() || blocked}>
        发送
        <ArrowUp size={16} aria-hidden />
      </button>
    </form>
  );
}

export function FindPlanet(props: PlanetProps) {
  const [compact, setCompact] = useState(false);
  const control = { compact, setCompact };
  const ready = !!props.roster && !!props.onAsk && !props.leaving && !props.notice;
  return (
    <section
      aria-label="星球找人"
      className="tp-chat find-planet"
      data-compact={compact}
      data-ready={ready}
    >
      <PlanetTop {...props} />
      <div className="find-main">
        <PlanetSky {...props} {...control} />
        {props.notice ? (
          <div className="tp-say tp-say-plain find-notice" role="status">
            {props.notice}
          </div>
        ) : (
          <div className="find-prompt">
            <p className="find-caption" role="status">
              {caption(props.roster)}
            </p>
            <Greeting {...props} />
            <SearchForm {...props} {...control} />
          </div>
        )}
      </div>
    </section>
  );
}
