"use client";

import type { MyEvents, OwnedEvent, PublicEvent } from "@jiaoji/schema";
import { Input } from "./controls";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { eventPhase, useSession } from "@jiaoji/web-kit/lib/session";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { LoginPrompt } from "./shell";
import { TextReveal } from "@jiaoji/web-kit/components/effects/text-reveal";
import { Group, type PosterInfo } from "./event-rail";

function usePosterInfo(
  data: MyEvents | null,
  setInfos: Dispatch<SetStateAction<Record<string, PosterInfo>>>,
) {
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
}

function useEventGroups(data: MyEvents | null) {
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
  return groups;
}

function useMyEvents() {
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
  usePosterInfo(data, setInfos);
  const groups = useEventGroups(data);

  return { data, infos, origin, signedOut, error, code, setCode, groups, session };
}

type EventListState = ReturnType<typeof useMyEvents>;
type IntroProps = { name: string; headline: [string, string] | null };
function Headline({ headline }: Pick<IntroProps, "headline">) {
  return (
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
  );
}

function EventsIntro({ name, headline }: IntroProps) {
  return (
    <header className="mv-hero">
      <div className="mv-hero-text">
        <span className="mv-kicker">
          <b aria-hidden="true">✦</b>
          {name ? `${name} 的活动` : "我的活动"}
        </span>
        <Headline headline={headline} />
      </div>
      <a className="mv-new" href="/organizer/new">
        办一场活动
        <span aria-hidden="true">→</span>
      </a>
    </header>
  );
}

function InvitationForm({ code, setCode }: Pick<EventListState, "code" | "setCode">) {
  return (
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
  );
}

function EventGroups({ data, groups, infos, origin }: EventListState) {
  return (
    <>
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
    </>
  );
}

/**
 * 活动系统的首页（侧栏“全部活动”）：邀请码在最上面，下面是我所有活动的海报。
 * 视觉照首页：浅薰衣草底、两行大字（紫色那行加青柠下划线）、斜放的卡片；标题逐字入场，海报依次升起，都尊重“减少动态效果”。
 * 活动都结束了的人登录后会落在这里（见 lib/session.ts 的 landingFor）。
 */
export function MyEventList() {
  const events = useMyEvents();
  const { signedOut, data, error, session, groups } = events;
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
      <EventsIntro name={name} headline={headline} />
      <InvitationForm code={events.code} setCode={events.setCode} />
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
      <EventGroups {...events} />
    </div>
  );
}
