import type { EventSummary } from "@jiaoji/schema";
import { useRef, useState, useEffect } from "react";
import { eventPhase, type Phase } from "@jiaoji/web-kit/lib/session";
import { Poster } from "./poster";
import { waiting } from "./invitation-state";
import { ParticipationNews } from "./member/news/participation";
import { posterAction, type PosterMap, type PosterInfo } from "./list-data";

const PHASE_TEXT: Record<Phase, string> = { live: "进行中", upcoming: "即将开始", ended: "已结束" };

function statusOf(item: EventSummary, phase: Phase) {
  if (item.status === "cancelled") return { text: "已取消", state: "ended" };
  if (item.status === "draft") return { text: "草稿", state: "draft" };
  if (phase === "ended") return { text: PHASE_TEXT.ended, state: phase };
  if (item.role === "member" && item.state === "pending")
    return { text: "待审核", state: "pending" };
  if (item.state === "waitlisted") return { text: "候补中", state: "pending" };
  if (item.time_pending) return { text: "报名中", state: "upcoming" };
  return { text: PHASE_TEXT[phase], state: phase };
}

const hrefOf = (item: EventSummary) =>
  item.role === "organizer"
    ? `/organizer/${item.id}` + (item.status === "cancelled" ? "#event-report" : "")
    : item.code
      ? `/e/${item.code}`
      : undefined;

type PosterItem = {
  item: EventSummary;
  info: PosterInfo | null | undefined;
  origin: string;
  index: number;
};

function PosterFallback({ item }: { item: EventSummary }) {
  return (
    <span
      style={{
        display: "grid",
        placeItems: "center",
        height: "100%",
        padding: "1rem",
        overflowWrap: "anywhere",
      }}
    >
      {item.title || "未命名活动"}
    </span>
  );
}

function PosterArt({
  item,
  info,
  origin,
  tag,
  organizer,
}: PosterItem & { tag: ReturnType<typeof statusOf>; organizer: boolean }) {
  return (
    <span className="mv-poster-art">
      {item.status === "cancelled" ? (
        <PosterFallback item={item} />
      ) : info ? (
        <Poster
          id={`mv-${item.id}`}
          info={info}
          joinPolicy={info.joinPolicy}
          eventId={item.id}
          posterId={info.posterId}
          code={item.code}
          url={item.code && origin ? `${origin}/e/${item.code}` : null}
        />
      ) : info === null ? (
        <PosterFallback item={item} />
      ) : (
        <span className="mv-poster-skel" aria-hidden="true" />
      )}
      <span className="mv-poster-tags">
        <span className="mv-chip" data-state={tag.state}>
          {tag.state === "live" && <i aria-hidden="true" />}
          {tag.text}
        </span>
        <span className="mv-chip mv-chip-soft">{organizer ? "我主办" : "我参加"}</span>
      </span>
    </span>
  );
}

/** 一场活动就是一张海报（和活动主页上的同一张）；状态贴在海报上，点开进活动 */
function PosterCard(props: PosterItem) {
  const { item, index } = props;
  const phase = eventPhase(item);
  const tag = statusOf(item, phase);
  const organizer = item.role === "organizer";
  const cancelled = item.status === "cancelled";
  const href = hrefOf(item);
  const action = href ? posterAction(item, phase) : "暂无链接";
  return (
    <li id={"event-" + item.id} style={{ "--i": index } as React.CSSProperties}>
      <a
        className="mv-poster"
        href={href}
        data-phase={tag.state}
        aria-label={`${item.title || "未命名活动"}，${tag.text}，${action}`}
      >
        <PosterArt {...props} tag={tag} organizer={organizer} />
        <span className="mv-poster-meta">
          <small>
            {cancelled
              ? "活动已取消"
              : item.status === "published"
                ? `${item.member_count} 人已报名`
                : "还没发布"}
          </small>
          <b>
            {action}
            {href && <span aria-hidden="true">→</span>}
          </b>
        </span>
      </a>
      {(cancelled || waiting(item.state)) && (
        <ParticipationNews
          eventId={item.id}
          eventHref={item.state === "active" && item.code ? "/e/" + item.code : undefined}
        />
      )}
    </li>
  );
}

function useRail(children: React.ReactNode) {
  const track = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const frame = useRef(0);

  const measure = () => {
    const element = track.current;
    if (!element) return;
    setEdge((current) => {
      const next = {
        start: element.scrollLeft < 8,
        end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 8,
      };
      return current.start === next.start && current.end === next.end ? current : next;
    });
  };
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  };
  useEffect(() => {
    measure();
    const element = track.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [children]);
  return { track, edge, onScroll };
}

function moveByCard(track: React.RefObject<HTMLUListElement | null>, direction: 1 | -1) {
  const element = track.current;
  if (!element) return;
  const cards = Array.from(element.children) as HTMLElement[];
  const pitch =
    cards.length > 1 ? cards[1]!.offsetLeft - cards[0]!.offsetLeft : element.clientWidth;
  element.scrollBy({ left: direction * pitch, behavior: "smooth" });
}

/** 一行横向平移的海报：触屏直接划，平板上鼠标用两边的箭头；电脑宽度不用滑，全部展开（见 app.css 末尾） */
function Rail({ label, children }: { label: string; children: React.ReactNode }) {
  const { track, edge, onScroll } = useRail(children);
  // 箭头一次走一张
  const move = (direction: 1 | -1) => moveByCard(track, direction);
  return (
    <div
      className="mv-rail-wrap"
      data-start={edge.start || undefined}
      data-end={edge.end || undefined}
    >
      <ul ref={track} className="mv-rail" aria-label={label} onScroll={onScroll}>
        {children}
      </ul>
      <button
        type="button"
        className="mv-arrow mv-arrow-prev"
        aria-label="前一张"
        onClick={() => move(-1)}
        disabled={edge.start}
      >
        ←
      </button>
      <button
        type="button"
        className="mv-arrow mv-arrow-next"
        aria-label="后一张"
        onClick={() => move(1)}
        disabled={edge.end}
      >
        →
      </button>
    </div>
  );
}

/** 最左边那张空白的海报：加号，点了去新建 */
function AddCard({
  href,
  label,
  note,
  index,
}: {
  href: string;
  label: string;
  note: string;
  index: number;
}) {
  return (
    <li style={{ "--i": index } as React.CSSProperties}>
      <a className="mv-poster mv-add" href={href}>
        <span className="mv-poster-art">
          <span className="mv-add-plus" aria-hidden="true">
            +
          </span>
          <span className="mv-add-label">{label}</span>
        </span>
        <span className="mv-poster-meta">
          <small>{note}</small>
        </span>
      </a>
    </li>
  );
}

export function Group({
  title,
  hint,
  items,
  infos,
  origin,
  add,
}: {
  title: string;
  hint?: string;
  items: EventSummary[];
  infos: PosterMap;
  origin: string;
  add?: { href: string; label: string; note: string };
}) {
  if (!items.length && !add) return null;
  return (
    <section className="mv-group">
      <h2>
        {title}
        <em>{items.length}</em>
      </h2>
      {hint && <p className="mv-hint">{hint}</p>}
      <Rail label={title}>
        {/* 加号放在最左边：海报多了也不用一直往右滑才找得到它 */}
        {add && <AddCard {...add} index={0} />}
        {items.map((item, i) => (
          <PosterCard
            key={item.id}
            item={item}
            info={infos[item.id]}
            origin={origin}
            index={i + 1}
          />
        ))}
      </Rail>
    </section>
  );
}
