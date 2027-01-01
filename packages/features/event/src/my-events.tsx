"use client";

import type { MyEvents } from "@jiaoji/schema";
import { Input } from "./controls";
import { useEffect, useMemo, useState } from "react";
import { eventPhase, landingFor, useSession } from "@jiaoji/web-kit/lib/session";
import { useInvitationCode } from "@jiaoji/web-kit/components/flow/shell";
import { LoginPrompt } from "./shell";
import { CloudState, PropIcon, SkyButton, SkyEdge, SkyImage, SkyNav } from "@jiaoji/web-kit/sky";
import "./my-events.css";
import { Group } from "./event-rail";
import { itemForPoster, readPoster, type PosterMap, type PosterInfo } from "./list-data";

function usePosterInfo(data: MyEvents | null) {
  const [loaded, setLoaded] = useState<{ data: MyEvents; infos: PosterMap }>();
  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    const update = (id: string, info: PosterInfo | null) => {
      if (controller.signal.aborted) return;
      setLoaded((previous) => ({
        data,
        infos: { ...(previous?.data === data ? previous.infos : {}), [id]: info },
      }));
    };
    for (const item of [...data.organized, ...data.joined]) {
      readPoster(item, controller.signal).then(
        (info) => {
          if (info) update(item.id, info);
        },
        () => update(item.id, null),
      );
    }
    return () => controller.abort();
  }, [data]);
  return loaded?.data === data ? loaded.infos : {};
}

function useEventGroups(data: MyEvents | null, infos: PosterMap) {
  const groups = useMemo(() => {
    const source = data ? [...data.organized, ...data.joined] : [];
    const all = source.map((item) => itemForPoster(item, infos[item.id]));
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
      cancelled: all.filter((item) => item.status === "cancelled"),
      drafts: all.filter((e) => e.status === "draft"),
      past: published
        .filter((e) => eventPhase(e) === "ended")
        .sort((a, b) => time(b.ends_at ?? b.starts_at) - time(a.ends_at ?? a.starts_at)),
    };
  }, [data, infos]);
  return groups;
}

function useMyEvents() {
  const [origin, setOrigin] = useState("");
  const [retrying, setRetrying] = useState(false);
  const { session, reload } = useSession();
  const signedOut = session.state === "anonymous";
  const data = session.state === "signed-in" ? session.events : null;
  const infos = usePosterInfo(data);
  const groups = useEventGroups(data, infos);
  useEffect(() => {
    if (!data || !window.location.hash.startsWith("#event-")) return;
    // 从通知返回时，列表可能晚于浏览器处理锚点才出现。
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({
      block: "center",
      inline: "center",
    });
  }, [data]);
  useEffect(() => setOrigin(window.location.origin), []);
  const error =
    session.state === "error"
      ? session.message
      : Object.values(infos).includes(null)
        ? "部分海报没能加载，你仍可按活动名称打开。"
        : "";
  async function retry() {
    if (retrying) return;
    setRetrying(true);
    try {
      await reload();
    } finally {
      setRetrying(false);
    }
  }
  return { data, infos, origin, signedOut, error, groups, session, retry, retrying };
}
type EventListState = ReturnType<typeof useMyEvents>;
type IntroProps = { name: string; headline: [string, string] | null };
function EventsIntro({ name, headline }: IntroProps) {
  return (
    <header className="event-world sky-surface">
      <div className="world-bar">
        <span>{name ? `${name} 的活动` : "我的活动"}</span>
        <a className="sky-press" href="/organizer/new">
          办一场活动 <span aria-hidden="true">→</span>
        </a>
      </div>
      <h1 aria-label={headline ? headline.join("") : "我的活动"}>
        {headline && (
          <>
            {headline[0]}
            <br />
            {headline[1]}
          </>
        )}
      </h1>
      <SkyImage
        name="world-home"
        width={1600}
        height={820}
        eager
        className="sky-float world-view"
      />
      <SkyEdge />
    </header>
  );
}

function InvitationForm() {
  const { code, change, message, open, valid } = useInvitationCode();
  return (
    <form id="mv-join" className="event-code sky-card" onSubmit={open}>
      <PropIcon name="ticket" eager />
      <Input
        id="invitation-code"
        aria-label="邀请码"
        aria-describedby="invitation-hint"
        placeholder="例如 GGZGNV"
        value={code}
        aria-invalid={!!message}
        autoCapitalize="characters"
        onChange={(event) => change(event.target.value)}
      />
      <SkyButton type="submit" disabled={!valid}>
        查看
      </SkyButton>
      <div className="event-hint">
        <label htmlFor="invitation-code">有邀请码？</label>
        <small id="invitation-hint" role="status" data-warning={!!message}>
          {message || "先查看活动，再确认报名或核验名单。入场不用先做画像。"}
        </small>
      </div>
    </form>
  );
}

function EventNav() {
  return (
    <SkyNav className="event-dock" aria-label="主导航">
      <a href="/events" aria-current="page">
        <PropIcon name="calendar" />
        全部活动
      </a>
      <a href="/organizer/new">
        <PropIcon name="pencil" />
        办一场活动
      </a>
      <a href="/inbox">
        <PropIcon name="chat" />
        收件箱
      </a>
      <a href="/chat">
        <PropIcon name="card" />
        我的画像
      </a>
    </SkyNav>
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
            add={{
              href: "/organizer/new",
              label: "办一场活动",
              note: "也可以接着填这台设备上的草稿",
            }}
          />
          <Group
            title="草稿"
            hint="点开草稿，继续修改或发布。"
            items={groups.drafts}
            infos={infos}
            origin={origin}
          />
        </>
      )}
      <Group title="往期" items={groups.past} infos={infos} origin={origin} />
      <Group title="已取消" items={groups.cancelled} infos={infos} origin={origin} />
    </>
  );
}

// 有当前活动、只剩往期和还没参加过的问候各不相同。
function headlineFor({ data, groups }: EventListState): IntroProps["headline"] {
  if (!data) return null;
  if (groups.current.length) return ["下一场活动，", "已经在等你。"];
  return groups.all.length ? ["这一段，", "都已经收好了。"] : ["还没有活动，", "先来一场吧。"];
}

export function MyEventList() {
  const events = useMyEvents();
  const { signedOut, data, error, session } = events;
  if (signedOut) return <LoginPrompt returnTo={landingFor("/events" + window.location.hash)} />;
  const name = session.state === "signed-in" ? session.account.display_name : "";
  return (
    <div className="event-list sky-motion">
      <EventsIntro name={name} headline={headlineFor(events)} />
      <div className="event-content">
        <InvitationForm />
        {error && (
          <CloudState compact role="alert" className="event-error sky-card">
            {error}{" "}
            <button
              disabled={events.retrying}
              type="button"
              className="ev-ghost"
              onClick={() => void events.retry()}
            >
              {events.retrying ? "正在重试…" : "重试"}
            </button>
          </CloudState>
        )}
        {!data && !error && (
          <CloudState pose="hi" role="status">
            正在加载…
          </CloudState>
        )}
        <EventGroups {...events} />
      </div>
      <EventNav />
    </div>
  );
}
