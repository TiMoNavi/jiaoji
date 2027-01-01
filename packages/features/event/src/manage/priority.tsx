import type { CSSProperties, ReactNode } from "react";
import { useState } from "react";
import { invitationSource } from "@jiaoji/web-kit/poster";
import { Island, PropIcon, SkyEdge, SkyImage } from "@jiaoji/web-kit/sky";
import type { Workspace } from "../manage";
import { invitationPoster } from "../poster";
import type { useRecap } from "./announcement";
import { afterPublish, awaitingApplications, type Attendance } from "./overview-model";
import { projection } from "./sign-in";
import { hostArtwork } from "./ui";

export type CurrentProps = {
  state: Workspace;
  visits?: Attendance;
  proposal: ReturnType<typeof useRecap>;
};
type HeroProps = Omit<CurrentProps, "proposal"> & { proposal?: CurrentProps["proposal"] };

function codeLink({ state, visits }: HeroProps) {
  const [desk] = visits?.desks ?? [];
  return desk && visits?.desks.length === 1 ? projection(state.event, desk.id) : "#event-code";
}

function Scene({ event }: Pick<Workspace, "event">) {
  const [failed, fail] = useState<string>();
  const source = event.settings.poster_id
    ? invitationSource({ id: "host", ...invitationPoster(event, null) }).background
    : null;
  if (source && source !== failed)
    return (
      <img
        className="console-upload"
        src={source}
        alt=""
        decoding="async"
        onError={() => fail(source)}
      />
    );
  return (
    <>
      <SkyImage name="extra-puff" className="console-puff sky-float" />
      <Island art={hostArtwork(event)} className="sky-float" eager />
    </>
  );
}

export function Banner({
  event,
  stage,
  children,
}: Pick<Workspace, "event" | "stage"> & { children: ReactNode }) {
  return (
    <section className="console-hero sky-surface" data-stage={stage} id="event-now">
      <div className="console-copy">{children}</div>
      <Scene event={event} />
      <SkyEdge />
    </section>
  );
}

export function Hero(props: HeroProps) {
  const { state, visits } = props;
  const { event, stage, timeline, roster } = state;
  const action = afterPublish(
    event,
    stage,
    timeline.data,
    visits,
    awaitingApplications(event, roster),
  );
  const alternate = action.alternative;
  const label = stage === "未开始" ? "报名中" : stage === "进行中" ? "正在进行" : stage;
  return (
    <Banner event={event} stage={stage}>
      <span>{label}</span>
      <h2>{action.headline}</h2>
      <p>{action.hint}</p>
      <a
        className="host-primary"
        href={action.href === "#event-code" ? codeLink(props) : action.href}
        onClick={
          action.href === "#event-recap"
            ? (e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey) void props.proposal?.start();
              }
            : undefined
        }
      >
        {action.title}
      </a>
      {alternate && (
        <a className="console-alt" href={alternate.href}>
          {alternate.title}
        </a>
      )}
    </Banner>
  );
}

function Stat({ label, value, limit }: { label: string; value?: number; limit?: number | null }) {
  const progress = limit && value != null ? Math.min(100, (value / limit) * 100) : 0;
  const style = limit != null ? ({ "--arrived": progress + "%" } as CSSProperties) : undefined;
  return (
    <div className={style ? "console-ring" : undefined} style={style}>
      <dt>{label}</dt>
      <dd>
        {value ?? "—"}
        {limit != null && <span> / {limit}</span>}
      </dd>
    </div>
  );
}

function Numbers({ state, visits }: CurrentProps) {
  const { event, stage } = state;
  const count = event.member_count;
  const pending = event.pending_count;
  const queue = event.waitlisted_count ?? 0;
  const left = visits ? Math.max(0, count - visits.here) : undefined;
  if (stage === "进行中")
    return (
      <dl className="console-numbers sky-card">
        <Stat label="已签到" value={visits?.here} limit={count} />
        <Stat label="还没到" value={left} />
      </dl>
    );
  return (
    <dl className="console-numbers sky-card">
      <Stat
        label={state.ended ? "报名" : "已报名"}
        value={count}
        limit={state.ended || event.join_policy === "roster" ? null : event.info.capacity}
      />
      {stage === "已结束" && <Stat label="到场" value={visits?.here} />}
      {!state.ended && (event.join_policy === "approval" || pending > 0) && (
        <Stat label="待审核" value={pending} />
      )}
      {!state.ended && queue > 0 && <Stat label="候补" value={queue} />}
    </dl>
  );
}

type Shortcut = [prop: string, label: string, href: string];

function Shortcuts(props: CurrentProps) {
  const code: Shortcut = ["ticket", "签到码", codeLink(props)];
  const note: Shortcut = ["bell", "发通知", "#event-announcement"];
  const running = props.state.stage === "进行中";
  const links: Shortcut[] = running
    ? [
        code,
        note,
        ["team", "补签", "#event-checkin-members"],
        ["cube", "现场板块", "#event-activities"],
      ]
    : [
        ["card", "发邀请", "#event-invite"],
        note,
        ["calendar", "改时间地点", "#event-reschedule"],
        code,
      ];
  return (
    <div className="console-shortcuts">
      {links.map(([icon, label, href]) => (
        <a className="sky-card sky-press" key={label} href={href}>
          <PropIcon name={icon} />
          {label}
        </a>
      ))}
    </div>
  );
}

export function Priority(props: CurrentProps) {
  return (
    <div className="console-priority">
      <Hero {...props} />
      <div className="console-stats">
        <Numbers {...props} />
        {!props.state.ended && <Shortcuts {...props} />}
      </div>
    </div>
  );
}
