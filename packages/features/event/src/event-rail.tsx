import type { EventSummary } from "@jiaoji/schema";
import { useRef, useState, useEffect } from "react";
import { Cloud, Island, skyStyle } from "@jiaoji/web-kit/sky";
import { invitationBackground, posterPreview } from "@jiaoji/web-kit/poster";
import "./event-rail.css";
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
};

const calendar = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  day: "numeric",
  month: "numeric",
  weekday: "short",
});

function EventDate({ item }: { item: EventSummary }) {
  if (item.time_pending || !item.starts_at)
    return <span className="event-date">{item.untimed ? "不设时间" : "时间待定"}</span>;
  const date = calendar.formatToParts(new Date(item.starts_at));
  const part = (key: string) => date.find((token) => token.type === key)?.value;
  return (
    <time className="event-date" dateTime={item.starts_at}>
      <strong>{part("day")}</strong>
      {part("month")} 月，{part("weekday")}
    </time>
  );
}

// 自传图可能较大，进入视野后再请求。外层的日期和入口始终可用。
function UploadedImage({ src }: { src: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [visible, reveal] = useState(false);
  const [failed, fail] = useState("");
  useEffect(() => {
    if (visible || !ref.current) return;
    if (!window.IntersectionObserver) {
      reveal(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) reveal(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);
  return (
    <img
      ref={ref}
      alt=""
      className="event-upload"
      src={visible && failed !== src ? src : undefined}
      onError={() => fail(src)}
      decoding="async"
    />
  );
}

function EventArtwork({ item, info, origin }: PosterItem) {
  if (item.status === "cancelled") return <Cloud pose="sleep" />;
  const options = {
    code: item.code,
    posterId: info ? info.posterId : item.poster_id,
    eventId: item.id,
  };
  const image = posterPreview(invitationBackground(options), "card");
  if (image) return <UploadedImage src={image} />;
  if (item.artwork) return <Island art={item.artwork} />;
  if (!info) return <Cloud pose="sleep" />;
  return (
    <span className="event-legacy">
      <Poster
        {...options}
        id={`mv-${item.id}`}
        info={info}
        joinPolicy={info.joinPolicy}
        url={item.code && origin ? `${origin}/e/${item.code}` : null}
      />
    </span>
  );
}

function PosterArt(props: PosterItem & { tag: ReturnType<typeof statusOf> }) {
  const { item, tag } = props;
  return (
    <span className="event-card-art sky-surface" style={item.artwork && skyStyle(item.artwork)}>
      <EventArtwork {...props} />
      <span className="event-tag" data-state={tag.state}>
        {tag.text}
      </span>
      <EventDate item={item} />
    </span>
  );
}

function CardDetails({ item, action }: { item: EventSummary; action: string }) {
  const note =
    item.status === "cancelled"
      ? "活动已取消"
      : item.status === "published"
        ? `${item.member_count} 人已报名`
        : "还没发布";
  return (
    <span className="event-card-info">
      <span>
        <b>{item.title || "未命名活动"}</b>
        <small>
          {note} · {item.role === "organizer" ? "我主办" : "我参加"}
        </small>
      </span>
      <strong>{action}</strong>
    </span>
  );
}

function PosterCard(props: PosterItem) {
  const { item } = props;
  const phase = eventPhase(item);
  const tag = statusOf(item, phase);
  const href = hrefOf(item);
  const action = href ? posterAction(item, phase) : "暂无链接";
  return (
    <li id={"event-" + item.id}>
      <a
        className="event-card sky-press"
        href={href}
        aria-label={`${item.title || "未命名活动"}，${tag.text}，${action}`}
      >
        <PosterArt {...props} tag={tag} />
        <CardDetails item={item} action={action} />
      </a>
      {(item.status === "cancelled" || waiting(item.state)) && (
        <ParticipationNews
          eventId={item.id}
          eventHref={item.state === "active" && item.code ? "/e/" + item.code : undefined}
        />
      )}
    </li>
  );
}

type GroupProps = {
  title: string;
  hint?: string;
  items: EventSummary[];
  infos: PosterMap;
  origin: string;
  add?: { href: string; label: string; note: string };
};

export function Group({ title, hint, items, infos, origin, add }: GroupProps) {
  if (!items.length && !add) return null;
  return (
    <section className="event-group">
      <h2>
        {title}
        <em>{items.length}</em>
      </h2>
      {hint && <p>{hint}</p>}
      {items.length > 0 && (
        <ul className="event-grid" aria-label={title}>
          {items.map((item) => (
            <PosterCard key={item.id} item={item} info={infos[item.id]} origin={origin} />
          ))}
        </ul>
      )}
      {add && (
        <a className="event-host sky-press" href={add.href}>
          <Cloud pose="write" />
          <span>
            <b>{add.label}</b>
            <small>{add.note}</small>
          </span>
          <span aria-hidden="true">→</span>
        </a>
      )}
    </section>
  );
}
