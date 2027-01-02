"use client";

import type { MyEvents } from "@jiaoji/schema";
import { Input } from "./controls";
import { useEffect, useMemo, useState } from "react";
import { eventPhase, landingFor, useSession } from "@jiaoji/web-kit/lib/session";
import { useInvitationCode } from "@jiaoji/web-kit/components/flow/shell";
import { LoginPrompt } from "./shell";
import { TextReveal } from "@jiaoji/web-kit/components/effects/text-reveal";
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

function InvitationForm() {
  const { code, change, message, open, valid } = useInvitationCode();
  return (
    <form id="mv-join" className="mv-join" onSubmit={open}>
      <div className="mv-join-text">
        <b>有邀请码？</b>
        <small role="status">
          {message || "先查看活动，再确认报名或核验名单。入场不用先做画像。"}
        </small>
      </div>
      <div className="mv-join-row">
        <Input
          aria-label="邀请码"
          placeholder="例如 GGZGNV"
          value={code}
          aria-invalid={!!message}
          autoCapitalize="characters"
          onChange={(event) => change(event.target.value)}
        />
        <button type="submit" className="mv-go" disabled={!valid}>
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

// 数据到了再定标题，免得逐字入场播两遍。
function headlineFor({ data, groups }: EventListState): IntroProps["headline"] {
  if (!data) return null;
  if (groups.current.length) return ["下一场活动，", "已经在等你。"];
  return groups.all.length ? ["这一段，", "都已经收好了。"] : ["还没有活动，", "先来一场吧。"];
}

/**
 * 活动系统的首页（侧栏“全部活动”）：邀请码在最上面，下面是我所有活动的海报。
 * 视觉照首页：浅薰衣草底、两行大字（紫色那行加青柠下划线）、斜放的卡片；标题逐字入场，海报依次升起，都尊重“减少动态效果”。
 * 活动都结束了的人登录后会落在这里（见 lib/session.ts 的 landingFor）。
 */
export function MyEventList() {
  const events = useMyEvents();
  const { signedOut, data, error, session } = events;
  if (signedOut) return <LoginPrompt returnTo={landingFor("/events" + window.location.hash)} />;
  const name = session.state === "signed-in" ? session.account.display_name : "";
  return (
    <div className="mv">
      <EventsIntro name={name} headline={headlineFor(events)} />
      <InvitationForm />
      {error && (
        <p role="alert" className="ev-error">
          {error}{" "}
          <button
            disabled={events.retrying}
            type="button"
            className="ev-ghost"
            onClick={() => void events.retry()}
          >
            {events.retrying ? "正在重试…" : "重试"}
          </button>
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
