"use client";

import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUp, UsersRound } from "lucide-react";
import type { PersonBrief } from "@jiaoji/schema";
import { SearchGlobe } from "@jiaoji/feature-event/people-orb";
import { PersonDetailDialog } from "@jiaoji/feature-discovery/people-cards";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import type { useAssistant } from "@/lib/assistant-thread";
import {
  activeDirection,
  canFindForTeam,
  type Home,
  type Venue,
} from "@/app/(product)/find/direction";
import { openingLine } from "./find-search";
import "@jiaoji/feature-event/people.css";
import "./find-planet.css";
import "./find-responsive.css";

type PlanetProps = {
  home: Home & { poster: Pick<Venue["poster"], "title"> };
  other: ReactNode;
  back: string;
  onAsk: (text: string) => void;
  onHistory: () => void;
  previous: boolean;
  leaving: boolean;
  question: string;
  retry: boolean;
  people: PersonBrief[];
  load: ReturnType<typeof useAssistant>["loadPerson"];
};

export function ToCards({ href }: { href: string }) {
  return (
    <a className="tp-ghost find-back" href={href} aria-label="回到刷卡片">
      <ArrowLeft aria-hidden size={18} />
      <span>回到刷卡片</span>
    </a>
  );
}

function PlanetTop({ home, other, previous, back, onHistory, leaving }: PlanetProps) {
  const phase = activeDirection(home);
  return (
    <>
      <header className="tp-chat-top find-toolbar">
        <ToCards href={back} />
        <h1>星球找人</h1>
        <div>
          {previous && (
            <button type="button" className="tp-ghost" disabled={leaving} onClick={onHistory}>
              继续对话
            </button>
          )}
          {other}
        </div>
      </header>
      <section className="find-direction" aria-label="本场找人">
        <strong>{home.poster.title}</strong>
        {phase && (
          <p>
            <span>{phase.label}</span>
            {phase.goal}
          </p>
        )}
        {canFindForTeam(home) && (
          <a href={`/discover?event=${home.event_id}&via=team`}>
            <UsersRound aria-hidden size={17} />
            为队伍找人
          </a>
        )}
      </section>
    </>
  );
}

type Selection = { person: PersonBrief; draft?: { draft_id: string; note: string } };
type Control = { compact: boolean; setCompact: (value: boolean) => void };
function PlanetSky({ people, home, load, compact, setCompact }: PlanetProps & Control) {
  const [selection, setSelection] = useState<Selection>();
  function open(index: number) {
    const person = people[index];
    if (person) setSelection({ person });
  }
  return (
    <div className="find-sky">
      <div className="find-orbit" inert={compact}>
        <SearchGlobe names={people.map((person) => person.name)} onSelect={open} />
      </div>
      {compact && (
        <button
          type="button"
          className="find-expand"
          aria-label="放大星球"
          onClick={() => setCompact(false)}
        />
      )}
      {selection && (
        <PersonDetailDialog
          eventId={home.event_id}
          person={selection.person}
          {...(selection.draft ? { introDraft: selection.draft } : {})}
          load={load}
          actions={{
            introduce: (person, draft) =>
              setSelection({ person, draft: draft ?? { draft_id: person.id, note: "" } }),
          }}
          onClose={() => setSelection(undefined)}
        />
      )}
    </div>
  );
}

const examples = ["会做供电的人", "能一起路演的人", "懂外壳结构的人"];
function Greeting({ previous, leaving, retry, onAsk }: PlanetProps) {
  return (
    <>
      <div className="tp-msg find-hello" data-from="ai">
        <Cloud className="tp-avatar" />
        <div className="tp-msg-body">
          <p className="tp-say tp-say-plain">{openingLine(previous)}</p>
          {retry && <p role="status">没能接上刚才的问题，请再说一遍。</p>}
        </div>
      </div>
      <div className="find-prompts" role="group" aria-label="试试这样问">
        {examples.map((example) => (
          <button key={example} type="button" disabled={leaving} onClick={() => onAsk(example)}>
            {example}
          </button>
        ))}
      </div>
    </>
  );
}

function SearchForm({ onAsk, leaving, question, setCompact }: PlanetProps & Control) {
  const [draft, setDraft] = useState("");
  return (
    <form
      className="find-question"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim() && !leaving) onAsk(draft.trim());
      }}
    >
      <input
        type="text"
        aria-label="输入框"
        placeholder="比如：会做供电的人"
        enterKeyHint="search"
        autoComplete="off"
        readOnly={leaving}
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
      <button type="submit" aria-label="发送" disabled={!draft.trim() || leaving}>
        去找
        <ArrowUp size={16} aria-hidden />
      </button>
    </form>
  );
}

export function FindPlanet(props: PlanetProps) {
  const [compact, setCompact] = useState(false);
  const control = { compact, setCompact };
  return (
    <section aria-label="星球找人" className="tp-chat find-planet" data-compact={compact}>
      <PlanetTop {...props} />
      <div className="find-main">
        <PlanetSky {...props} {...control} />
        <div className="find-prompt">
          <Greeting {...props} />
          <SearchForm {...props} {...control} />
        </div>
      </div>
    </section>
  );
}
