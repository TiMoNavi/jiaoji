"use client";

/**
 * 活动主页上的“都有谁”：一颗发光的星球，参加者的名字绕着它转（可以拖动），背后飘着弹幕，
 * 每隔一会儿点亮一位，闪出“某某 也在这儿”。下面是完整名单。
 * 数据来自 GET /invites/{code}/people，按主办方设置的可见范围裁剪；未获准时只显示匿名光点和说明。
 * 3D 球面的算法沿用进场页的词球（components/flow/word-fields.tsx）。
 */
import type { EventPeople, EventPerson, PeopleVisibility } from "@jiaoji/schema";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@jiaoji/api-client";
import { MemberPortrait } from "./member-portrait";
import { PersonCard } from "./person-card";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";

import { dragOrb, useOrbAnimation } from "./orb-animation";

const LIST_STEP = 30;

type PeopleState = { data: EventPeople | null; notice?: string };
const PeopleContext = createContext<PeopleState>({ data: null });
export const usePeople = () => useContext(PeopleContext);

type PeopleProps = {
  code: string;
  visibility: PeopleVisibility;
  audience: PeopleVisibility;
  children: ReactNode;
};

function checkedPeople(
  data: EventPeople,
  visibility: PeopleVisibility,
  audience: PeopleVisibility,
): PeopleState {
  if (data.visibility !== visibility || !data.visible) {
    return { data: null, notice: "名单可见范围已变化，请刷新再试" };
  }
  // 场内可读到未发布画像者的名字，场外只接收服务端按本人授权裁剪的公开项。
  if (audience !== "public") return { data };
  return { data: { ...data, items: data.items.filter((person) => person.has_profile) } };
}

/** 邀请码或查看权限改变时，父组件会连同已打开的简卡一起重置。 */
export function PeopleProvider({ code, visibility, audience, children }: PeopleProps) {
  const allowed = visibility === "public" || audience === "organizer" || audience === visibility;
  const [state, setState] = useState<PeopleState>({ data: null });
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    api<EventPeople>(`/invites/${encodeURIComponent(code)}/people`, "GET", undefined, signal)
      .then((data) => {
        if (!controller.signal.aborted) setState(checkedPeople(data, visibility, audience));
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState({ data: null, notice: "暂时看不到名单，稍后刷新再试" });
      });
    return () => controller.abort();
  }, [code, allowed, visibility, audience]);
  const notice = visibility === "organizer" ? "参加者名单只有主办方能看" : "名单仅限已入场成员查看";
  const value = allowed ? state : { data: null, notice };
  return <PeopleContext.Provider value={value}>{children}</PeopleContext.Provider>;
}

type View = "orb" | "list";

function peopleCaption({ data, notice }: PeopleState) {
  if (notice) return notice;
  if (!data) return "正在看看都有谁…";
  if (data.total === 0) return "还没有人报名，来做第一个";
  if (!data.items.length) return "暂时没有可查看的公开成员";
  return "转一转星球，点一个人看 TA 的简卡。到场后 AI 会告诉你先认识谁";
}

function usePeopleView() {
  const state = usePeople();
  const people = state.data;
  const [view, setView] = useState<View>("orb");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<EventPerson | null>(null);

  const total = people?.total ?? 0;
  // 主办方排在最前，其余保持报名顺序
  const items = useMemo(
    () =>
      [...(people?.items ?? [])].sort(
        (a, b) => Number(b.role === "organizer") - Number(a.role === "organizer"),
      ),
    [people],
  );
  const shown = useMemo(() => {
    const word = query.trim().toLowerCase();
    return word
      ? items.filter((person) => person.display_name.toLowerCase().includes(word))
      : items;
  }, [items, query]);
  const caption = peopleCaption(state);
  const named = !!people?.visible && items.length > 0;
  return { view, setView, query, setQuery, picked, setPicked, total, items, shown, caption, named };
}

type PeopleView = ReturnType<typeof usePeopleView>;
function Headline({ total, caption }: PeopleView) {
  return (
    <header className="ev-people-head">
      <h2>
        {total > 0 ? (
          <>
            已经有 <em>{total}</em> 人报名
          </>
        ) : (
          "都有谁"
        )}
      </h2>
      <p>{caption}</p>
    </header>
  );
}

function ViewBar({ view, setView, query, setQuery }: PeopleView) {
  return (
    <div className="ev-people-bar">
      <div className="ev-seg" role="group" aria-label="看法">
        <button type="button" aria-pressed={view === "orb"} onClick={() => setView("orb")}>
          星球
        </button>
        <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
          名单
        </button>
      </div>
      {view === "list" && (
        <input
          type="search"
          className="ev-people-search"
          placeholder="找一个名字"
          aria-label="按名字找人"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
    </div>
  );
}

/** “人员”区：星球和名单两种看法，点一个人出简卡 */
export function PeopleSection({ code }: { code: string }) {
  void code;
  const selection = usePeopleView();
  const { named, view, items, total, setPicked, shown, query, picked } = selection;
  return (
    <section className="ev-people" aria-label="参加的人">
      <Headline {...selection} />
      {named && <ViewBar {...selection} />}
      {(!named || view === "orb") && (
        <Orb
          people={named ? items : []}
          dots={named ? 0 : Math.max(Math.min(total, 40), 12)}
          onSelect={named ? setPicked : undefined}
        />
      )}
      {named && view === "list" && (
        <PeopleList
          items={shown}
          empty={query.trim() ? `没有叫“${query.trim()}”的人` : ""}
          onSelect={setPicked}
        />
      )}

      <PersonCard person={picked} onClose={() => setPicked(null)} />
    </section>
  );
}

type OrbProps = {
  people: EventPerson[];
  dots: number;
  onSelect?: (person: EventPerson) => void;
};

function NameLanes({ lanes }: { lanes: string[][] }) {
  if (!lanes.length) return null;
  return (
    <div className="ev-orb-lanes" aria-hidden="true">
      {lanes.map((names, lane) => (
        <div key={lane} className="ev-orb-lane" style={{ "--lane": lane } as React.CSSProperties}>
          <div className="ev-orb-track">
            {[...names, ...names].map((name, index) => (
              <span key={index}>{name}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

type OrbState = ReturnType<typeof useOrbAnimation>;
type OrbPeopleProps = { orb: OrbState; onSelect: OrbProps["onSelect"] };
function OrbPeople({ orb, onSelect }: OrbPeopleProps) {
  const { shown, nodes, spot, spin } = orb;
  return shown.map((person, i) => {
    return (
      <span
        key={`${person.handle ?? person.display_name}-${i}`}
        ref={(el) => {
          nodes.current[i] = el;
        }}
        className="ev-orb-person"
        role={onSelect ? "button" : undefined}
        tabIndex={onSelect ? 0 : undefined}
        onClick={() => onSelect && spin.current.moved < 8 && onSelect(person)}
        onKeyDown={(event) => {
          if (onSelect && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            onSelect(person);
          }
        }}
        data-spot={spot === i || undefined}
        data-organizer={person.role === "organizer" || undefined}
        title={
          person.role === "organizer" ? `${person.display_name}（主办方）` : person.display_name
        }
      >
        <MemberPortrait size={24} />
        <span style={{ maxWidth: "min(12em,38vw)", overflow: "hidden", textOverflow: "ellipsis" }}>
          {person.display_name}
        </span>
        {!person.has_profile && <ProfileStatusMark inline />}
      </span>
    );
  });
}

function OrbDots({ orb, dots }: { orb: OrbState; dots: number }) {
  const { nodes } = orb;
  return Array.from({ length: dots }, (_, i) => (
    <span
      key={i}
      ref={(el) => {
        nodes.current[i] = el;
      }}
      className="ev-orb-dot"
      aria-hidden="true"
    />
  ));
}

function Globe({ orb, dots, onSelect }: OrbPeopleProps & { dots: number }) {
  const { box, spin, shown } = orb;
  return (
    <div
      ref={box}
      className="ev-orb"
      onPointerEnter={() => (spin.current.hover = true)}
      onPointerLeave={() => Object.assign(spin.current, { hover: false, dragging: false })}
      onPointerDown={(e) =>
        Object.assign(spin.current, { dragging: true, moved: 0, px: e.clientX, py: e.clientY })
      }
      onPointerUp={() => (spin.current.dragging = false)}
      onPointerMove={(event) => dragOrb(spin, event)}
    >
      <span className="ev-orb-core" aria-hidden="true">
        <i />
      </span>
      <span className="ev-orb-ring" aria-hidden="true" />
      <span className="ev-orb-ring ev-orb-ring-2" aria-hidden="true" />
      {shown.length > 0 ? (
        <OrbPeople orb={orb} onSelect={onSelect} />
      ) : (
        <OrbDots orb={orb} dots={dots} />
      )}
    </div>
  );
}

function Orb({ people, dots, onSelect }: OrbProps) {
  const orb = useOrbAnimation(people, dots);
  const { spot, lanes, shown } = orb;
  const spotted = spot !== null ? shown[spot] : undefined;

  return (
    <div className="ev-orb-stage">
      <NameLanes lanes={lanes} />
      <Globe orb={orb} dots={dots} onSelect={onSelect} />
      <p className="ev-orb-flash" aria-live="polite">
        {spotted && (
          <span key={spot}>
            「{spotted.display_name}」{spotted.role === "organizer" ? "是这场的主办方" : "也在这儿"}
          </span>
        )}
      </p>
    </div>
  );
}

type PeopleListProps = {
  items: EventPerson[];
  empty: string;
  onSelect: (person: EventPerson) => void;
};

function PeopleList({ items, empty, onSelect }: PeopleListProps) {
  const [limit, setLimit] = useState(LIST_STEP);
  if (items.length === 0) return <p className="ev-people-empty">{empty}</p>;
  return (
    <div className="ev-people-list">
      <ul>
        {items.slice(0, limit).map((person, index) => (
          <li
            key={`${person.handle ?? person.display_name}-${index}`}
            style={person.role === "organizer" ? { gridColumn: "1 / -1" } : undefined}
          >
            <button
              type="button"
              onClick={() => onSelect(person)}
              aria-label={`看 ${person.display_name} 的简卡`}
            >
              <MemberPortrait size={28} />
              <span title={person.display_name}>{person.display_name}</span>
              {!person.has_profile && <ProfileStatusMark inline />}
              {person.role === "organizer" && <small>主办方</small>}
            </button>
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <button
          type="button"
          className="ev-ghost ev-people-more"
          onClick={() => setLimit(items.length)}
        >
          展开全部 {items.length} 人
        </button>
      )}
    </div>
  );
}
