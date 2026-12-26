"use client";

/**
 * 活动主页上的“都有谁”：一颗发光的星球，参加者的名字绕着它转（可以拖动），背后飘着弹幕，
 * 每隔一会儿点亮一位，闪出“某某 也在这儿”。下面是完整名单。
 * 数据来自 GET /invites/{code}/people，按主办方设置的可见范围裁剪；看不到名单时只显示匿名光点和人数。
 * 3D 球面的算法沿用进场页的词球（components/flow/word-fields.tsx）。
 */
import type { EventPeople, EventPerson } from "@jiaoji/schema";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { PersonCard } from "./person-card";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";

const ORB_LIMIT = 36;
const LIST_STEP = 30;

type PeopleState = { data: EventPeople | null; failed: boolean };
const PeopleContext = createContext<PeopleState>({ data: null, failed: false });
export const usePeople = () => useContext(PeopleContext);

/** 读一次名单，切换条上的人数和“人员”区共用 */
export function PeopleProvider({ code, children }: { code: string; children: ReactNode }) {
  const [state, setState] = useState<PeopleState>({ data: null, failed: false });
  useEffect(() => {
    api<EventPeople>(`/invites/${encodeURIComponent(code)}/people`).then(
      (data) => setState({ data, failed: false }),
      () => setState({ data: null, failed: true }),
    );
  }, [code]);
  return <PeopleContext.Provider value={state}>{children}</PeopleContext.Provider>;
}

type View = "orb" | "list";

/** “人员”区：星球和名单两种看法，点一个人出简卡 */
export function PeopleSection({ code }: { code: string }) {
  void code;
  const { data: people, failed } = usePeople();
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

  const caption = failed
    ? "暂时看不到名单，稍后刷新再试"
    : !people
      ? "正在看看都有谁…"
      : total === 0
        ? "还没有人报名，来做第一个"
        : people.visible
          ? "转一转星球，点一个人看 TA 的简卡。到场后 AI 会告诉你先认识谁"
          : people.visibility === "organizer"
            ? "参加者名单只有主办方能看"
            : "报名入场后就能看到都有谁";
  const named = !!people?.visible && items.length > 0;

  return (
    <section className="ev-people" aria-label="参加的人">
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

      {named && (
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
      )}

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

function Orb({
  people,
  dots,
  onSelect,
}: {
  people: EventPerson[];
  dots: number;
  onSelect?: (person: EventPerson) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const nodes = useRef<(HTMLElement | null)[]>([]);
  const spin = useRef({
    x: -0.32,
    y: 0,
    vx: 0,
    vy: 0.0028,
    dragging: false,
    moved: 0,
    px: 0,
    py: 0,
    hover: false,
  });
  const [spot, setSpot] = useState<number | null>(null);
  // 每个人当前离屏幕多近（0 背面，1 正面）：点亮时只挑转到正面的人
  const depths = useRef<number[]>([]);
  // 球上最多放这么多人，其余的在下面的名单里
  const shown = useMemo(() => people.slice(0, ORB_LIMIT), [people]);
  const count = shown.length || dots;
  const lanes = useMemo(() => {
    if (people.length < 4) return [];
    const names = people.map((person) => person.display_name);
    return [0, 1, 2].map((lane) => names.filter((_, index) => index % 3 === lane));
  }, [people]);

  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // 斐波那契球面：让人均匀铺开
    const points = Array.from({ length: count }, (_, i) => {
      const y = 1 - ((i + 0.5) / count) * 2;
      const r = Math.sqrt(1 - y * y);
      const a = i * Math.PI * (3 - Math.sqrt(5));
      return [Math.cos(a) * r, y, Math.sin(a) * r] as const;
    });
    let frame = 0;
    const draw = () => {
      const s = spin.current;
      if (!s.dragging && !calm) {
        s.y += s.hover ? s.vy * 0.3 : s.vy;
        s.x += s.vx;
        s.vx *= 0.95;
        s.vy += (0.0028 - s.vy) * 0.03;
      }
      const w = box.current?.clientWidth ?? 520;
      const h = box.current?.clientHeight ?? 360;
      const radius = Math.min(w * 0.4, h * 0.42, 230);
      points.forEach(([x, y, z], i) => {
        const el = nodes.current[i];
        if (!el) return;
        const x1 = x * Math.cos(s.y) + z * Math.sin(s.y);
        const z1 = -x * Math.sin(s.y) + z * Math.cos(s.y);
        const y1 = y * Math.cos(s.x) - z1 * Math.sin(s.x);
        const z2 = y * Math.sin(s.x) + z1 * Math.cos(s.x);
        const depth = (z2 + 1) / 2;
        depths.current[i] = depth;
        el.style.transform = `translate(-50%, -50%) translate3d(${x1 * radius}px, ${y1 * radius}px, 0) scale(${0.62 + depth * 0.5})`;
        el.style.opacity = String(0.28 + depth * 0.72);
        el.style.zIndex = String(Math.round(depth * 100));
        // 转到背面的人名字淡掉，只留头像
        if (depth < 0.42) el.dataset.back = "";
        else delete el.dataset.back;
      });
      frame = requestAnimationFrame(draw);
    };
    draw();
    // 每隔一会儿点亮一位，像在人群里认出一个人
    const pick = () => {
      const front = depths.current
        .map((depth, i) => (depth > 0.6 ? i : -1))
        .filter((i) => i >= 0 && i < shown.length);
      const pool = front.length ? front : shown.map((_, i) => i);
      setSpot(pool[Math.floor(Math.random() * pool.length)] ?? null);
    };
    const timer = calm || !shown.length ? 0 : window.setInterval(pick, 2600);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, [count, shown.length]);

  const spotted = spot !== null ? shown[spot] : undefined;

  return (
    <div className="ev-orb-stage">
      {lanes.length > 0 && (
        <div className="ev-orb-lanes" aria-hidden="true">
          {lanes.map((names, lane) => (
            <div
              key={lane}
              className="ev-orb-lane"
              style={{ "--lane": lane } as React.CSSProperties}
            >
              <div className="ev-orb-track">
                {[...names, ...names].map((name, index) => (
                  <span key={index}>{name}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <div
        ref={box}
        className="ev-orb"
        onPointerEnter={() => (spin.current.hover = true)}
        onPointerLeave={() => Object.assign(spin.current, { hover: false, dragging: false })}
        onPointerDown={(e) =>
          Object.assign(spin.current, { dragging: true, moved: 0, px: e.clientX, py: e.clientY })
        }
        onPointerUp={() => (spin.current.dragging = false)}
        onPointerMove={(e) => {
          const s = spin.current;
          if (!s.dragging) return;
          const dx = e.clientX - s.px;
          const dy = e.clientY - s.py;
          s.moved += Math.abs(dx) + Math.abs(dy);
          s.y += dx * 0.006;
          s.x -= dy * 0.006;
          s.vy = dx * 0.002;
          s.vx = -dy * 0.001;
          s.px = e.clientX;
          s.py = e.clientY;
        }}
      >
        <span className="ev-orb-core" aria-hidden="true">
          <i />
        </span>
        <span className="ev-orb-ring" aria-hidden="true" />
        <span className="ev-orb-ring ev-orb-ring-2" aria-hidden="true" />
        {shown.length > 0
          ? shown.map((person, i) => {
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
                    person.role === "organizer"
                      ? `${person.display_name}（主办方）`
                      : person.display_name
                  }
                >
                  <b style={avatarStyle(person.display_name)}>{avatarText(person.display_name)}</b>
                  {person.display_name}
                  {!person.has_profile && <ProfileStatusMark />}
                </span>
              );
            })
          : Array.from({ length: dots }, (_, i) => (
              <span
                key={i}
                ref={(el) => {
                  nodes.current[i] = el;
                }}
                className="ev-orb-dot"
                aria-hidden="true"
              />
            ))}
      </div>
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

function PeopleList({
  items,
  empty,
  onSelect,
}: {
  items: EventPerson[];
  empty: string;
  onSelect: (person: EventPerson) => void;
}) {
  const [limit, setLimit] = useState(LIST_STEP);
  if (items.length === 0) return <p className="ev-people-empty">{empty}</p>;
  return (
    <div className="ev-people-list">
      <ul>
        {items.slice(0, limit).map((person, index) => (
          <li key={`${person.handle ?? person.display_name}-${index}`}>
            <button
              type="button"
              onClick={() => onSelect(person)}
              aria-label={`看 ${person.display_name} 的简卡`}
            >
              <b style={avatarStyle(person.display_name)} aria-hidden="true">
                {avatarText(person.display_name)}
              </b>
              <span>{person.display_name}</span>
              {!person.has_profile && <ProfileStatusMark />}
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
