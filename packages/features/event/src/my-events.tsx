"use client";

import type { EventInfo, EventSummary, MyEvents, OwnedEvent, PublicEvent } from "@jiaoji/schema";
import { Input } from "./controls";
import { useEffect, useMemo, useRef, useState } from "react";
import { eventPhase, useSession, type Phase } from "@jiaoji/web-kit/lib/session";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { LoginPrompt } from "./shell";
import { Poster } from "./poster";
import { TextReveal } from "@jiaoji/web-kit/components/effects/text-reveal";

type PosterInfo = EventInfo & { posterId?: string };

const PHASE_TEXT: Record<Phase, string> = { live: "进行中", upcoming: "即将开始", ended: "已结束" };

function statusOf(item: EventSummary, phase: Phase) {
  if (item.status === "draft") return { text: "草稿", state: "draft" };
  if (item.role === "member" && item.state === "pending")
    return { text: "待审批", state: "pending" };
  return { text: PHASE_TEXT[phase], state: phase };
}

const hrefOf = (item: EventSummary) =>
  item.role === "organizer" ? `/organizer/${item.id}` : `/e/${item.code}`;

/** 一场活动就是一张海报（和活动主页上的同一张）；状态贴在海报上，点开进活动 */
function PosterCard({
  item,
  info,
  origin,
  index,
}: {
  item: EventSummary;
  info: PosterInfo | undefined;
  origin: string;
  index: number;
}) {
  const phase = eventPhase(item);
  const tag = statusOf(item, phase);
  const organizer = item.role === "organizer";
  return (
    <li style={{ "--i": index } as React.CSSProperties}>
      <a
        className="mv-poster"
        href={hrefOf(item)}
        data-phase={item.status === "draft" ? "draft" : phase}
        aria-label={`${item.title || "未命名活动"}，${tag.text}`}
      >
        <span className="mv-poster-art">
          {info ? (
            <Poster
              id={`mv-${item.id}`}
              info={info}
              eventId={item.id}
              posterId={info.posterId}
              code={item.code}
              url={item.code && origin ? `${origin}/e/${item.code}` : null}
            />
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
        <span className="mv-poster-meta">
          <small>
            {item.status === "published" ? `${item.member_count} 人已报名` : "还没发布"}
          </small>
          <b>
            {organizer ? "管理活动" : "进入活动"}
            <span aria-hidden="true">→</span>
          </b>
        </span>
      </a>
    </li>
  );
}

/** 一行横向平移的海报：触屏直接划，平板上鼠标用两边的箭头；电脑宽度不用滑，全部展开（见 app.css 末尾） */
function Rail({ label, children }: { label: string; children: React.ReactNode }) {
  const track = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const frame = useRef(0);

  const measure = () => {
    const el = track.current;
    if (!el) return;
    setEdge((cur) => {
      const next = {
        start: el.scrollLeft < 8,
        end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8,
      };
      return cur.start === next.start && cur.end === next.end ? cur : next;
    });
  };
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  };
  useEffect(() => {
    measure();
    const el = track.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [children]);
  // 箭头一次走一张
  const move = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const cards = Array.from(el.children) as HTMLElement[];
    const pitch = cards.length > 1 ? cards[1]!.offsetLeft - cards[0]!.offsetLeft : el.clientWidth;
    el.scrollBy({ left: dir * pitch, behavior: "smooth" });
  };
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

function Group({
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
  infos: Record<string, PosterInfo>;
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

/**
 * 活动系统的首页（侧栏“全部活动”）：邀请码在最上面，下面是我所有活动的海报。
 * 视觉照首页：浅薰衣草底、两行大字（紫色那行加青柠下划线）、斜放的卡片；标题逐字入场，海报依次升起，都尊重“减少动态效果”。
 * 活动都结束了的人登录后会落在这里（见 lib/session.ts 的 landingFor）。
 */
export function MyEventList() {
  const [data, setData] = useState<MyEvents | null>(null);
  const [infos, setInfos] = useState<Record<string, PosterInfo>>({});
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [origin, setOrigin] = useState("");
  const { session } = useSession();

  useEffect(() => {
    setOrigin(window.location.origin);
    api<MyEvents>("/events").then(setData, (failure) => {
      if (failure instanceof ApiFailure && failure.code === "unauthorized") setSignedOut(true);
      else setError(errorText(failure));
    });
  }, []);

  // 海报要完整的活动信息，列表里只有摘要：已发布的读公开页，草稿读主办方自己的那份
  useEffect(() => {
    if (!data) return;
    let alive = true;
    for (const item of [...data.organized, ...data.joined]) {
      if (item.status === "published" && item.role === "member" && item.state === "removed")
        continue;
      const load =
        item.status === "published" && item.code
          ? api<PublicEvent>(`/invites/${item.code}`).then((e) => ({
              ...e.info,
              posterId: e.settings.poster_id,
            }))
          : item.role === "organizer"
            ? api<OwnedEvent>(`/events/${item.id}`).then((e) => ({
                ...e.info,
                posterId: e.settings.poster_id,
              }))
            : null;
      load?.then(
        (info) => alive && setInfos((current) => ({ ...current, [item.id]: info })),
        () => null,
      );
    }
    return () => {
      alive = false;
    };
  }, [data]);

  const groups = useMemo(() => {
    const all = data ? [...data.organized, ...data.joined] : [];
    const published = all.filter(
      (e) => e.status === "published" && !(e.role === "member" && e.state === "removed"),
    );
    const time = (value: string | null) => (value ? Date.parse(value) : Infinity);
    const current = published
      .filter((e) => eventPhase(e) !== "ended")
      .sort((a, b) => time(a.starts_at) - time(b.starts_at));
    // 正在进行的排在最前，其次是最近要开始的
    current.sort((a, b) => Number(eventPhase(b) === "live") - Number(eventPhase(a) === "live"));
    return {
      all,
      current,
      drafts: all.filter((e) => e.status === "draft"),
      past: published
        .filter((e) => eventPhase(e) === "ended")
        .sort((a, b) => time(b.ends_at ?? b.starts_at) - time(a.ends_at ?? a.starts_at)),
    };
  }, [data]);

  if (signedOut) return <LoginPrompt returnTo="/events" />;
  const name = session.state === "signed-in" ? session.account.display_name : "";
  const loaded = data !== null;
  // 标题两段：数据到了再定，免得逐字入场播两遍
  const headline: [string, string] | null = !loaded
    ? null
    : groups.current.length
      ? ["下一场活动，", "已经在等你。"]
      : groups.all.length
        ? ["这一段，", "都已经收好了。"]
        : ["还没有活动，", "先来一场吧。"];

  return (
    <div className="mv">
      <header className="mv-hero">
        <div className="mv-hero-text">
          <span className="mv-kicker">
            <b aria-hidden="true">✦</b>
            {name ? `${name} 的活动` : "我的活动"}
          </span>
          <h1 aria-label={headline ? headline.join("") : "我的活动"}>
            {headline && (
              <span key={headline.join()} aria-hidden="true">
                <TextReveal
                  text={headline[0]}
                  by="char"
                  as="span"
                  className="mv-line"
                  stagger={55}
                  duration={900}
                />
                <span className="mv-ink">
                  <TextReveal
                    text={headline[1]}
                    by="char"
                    as="span"
                    className="mv-line mv-line-ink"
                    delay={260}
                    stagger={62}
                    duration={1000}
                  />
                </span>
              </span>
            )}
          </h1>
        </div>
        <a className="mv-new" href="/organizer/new">
          办一场活动
          <span aria-hidden="true">→</span>
        </a>
      </header>

      <form
        id="mv-join"
        className="mv-join"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) window.location.assign(`/e/${code.trim().toUpperCase()}`);
        }}
      >
        <div className="mv-join-text">
          <b>有邀请码？</b>
          <small>输入主办方给你的邀请码，先看看活动再决定加不加入</small>
        </div>
        <div className="mv-join-row">
          <Input
            aria-label="邀请码"
            placeholder="例如 GGZGNV"
            maxLength={8}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <button type="submit" className="mv-go" disabled={code.trim().length < 6}>
            查看
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {!data && !error && (
        <p role="status" className="ap-loading">
          正在加载…
        </p>
      )}

      {data && (
        <>
          <Group
            title="进行中和接下来"
            items={groups.current}
            infos={infos}
            origin={origin}
            add={{ href: "/organizer/new", label: "办一场活动", note: "说一句想法，AI 帮你起草" }}
          />
          <Group
            title="草稿"
            hint="还没发布，只有你看得到。"
            items={groups.drafts}
            infos={infos}
            origin={origin}
            add={{ href: "/organizer/new/form", label: "新建草稿", note: "自己填一张表" }}
          />
        </>
      )}
      <Group title="往期" items={groups.past} infos={infos} origin={origin} />
    </div>
  );
}
