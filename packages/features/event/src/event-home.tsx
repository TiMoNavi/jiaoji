/**
 * 活动主页模版：固定版式，只填数据。手机上先是海报，电脑上左海报右详情。
 * 视觉来源：docs/design/mockups/event-page.html。没填的栏目整块不显示。
 */
import { PropIcon, skyStyle } from "@jiaoji/web-kit/sky";
import "./event-invite.css";
import { joinOptions, type PublicEvent } from "@jiaoji/schema";
import { capacityHint, waiting } from "./invitation-state";
import { CancelledEvent } from "./event-cancelled";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { JoinButton } from "./join-button";
import { RosterClaim } from "./roster-claim";
import type { ReactNode } from "react";
import { memberAccess } from "./member/access";
import { EventTabs } from "./event-tabs";
import { PeopleProvider, PeopleSection } from "./people-orb";
import { invitationPoster, Poster } from "./poster";
import { PosterDialog } from "./poster-dialog";

const HIGHLIGHT_STYLES = [
  { color: "#efebff", icon: "rocket" },
  { color: "#ffe9f3", icon: "team" },
  { color: "#e6f3ff", icon: "chat" },
  { color: "#fff2e0", icon: "trophy" },
];

type EventHomeProps = {
  event: PublicEvent;
  url: string;
  ended: boolean;
  /** 已经在工作台壳里（登录后的成员和主办方）：外层不再是 main */
  embedded?: boolean;
  activityPanel: ReactNode;
  /** 只读预览不挂载会处理报名回跳或名单链接的操作区。 */
  previewActions?: ReactNode;
};

type EventSummary = Pick<EventHomeProps, "event">;
type EventDetails = { info: PublicEvent["info"] };

function eventTime({ info, registration }: PublicEvent, ended: boolean) {
  if (info.time_pending)
    return { date: "时间待定", hours: ended ? "已结束" : registration === "open" ? "报名中" : "" };
  if (info.untimed && !info.starts_at)
    return { date: ended ? "已结束" : "进行中", hours: "主办方手动推进" };
  return describeTime(info.starts_at, info.ends_at);
}

function invitationFacts({ event, ended }: Pick<EventHomeProps, "event" | "ended">) {
  const { info, join_policy } = event;
  const time = eventTime(event, ended);
  const option = joinOptions[join_policy];
  return [
    { icon: "calendar", label: "时间", value: time.date, note: time.hours },
    { icon: "map", label: "地点", value: info.location, note: "" },
    {
      icon: "ticket",
      label: "谁能来",
      value: option.label,
      note:
        join_policy === "approval" ? "需要主办方通过" : join_policy === "roster" ? option.hint : "",
    },
    ...(join_policy !== "roster" && info.capacity
      ? [
          {
            icon: "team",
            label: "名额",
            value: info.capacity + " 人",
            note: !ended && event.registration === "open" ? capacityHint(event) : "",
          },
        ]
      : []),
    ...(info.fee ? [{ icon: "form", label: "费用", value: info.fee, note: "" }] : []),
  ];
}

function Facts(props: Pick<EventHomeProps, "event" | "ended">) {
  const facts = invitationFacts(props);
  return (
    <dl className="ev-facts">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>
            <PropIcon name={fact.icon} />
            {fact.label}
          </dt>
          <dd>
            {fact.value}
            {fact.note && <small>{fact.note}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function EventHeading({ event, ended }: Pick<EventHomeProps, "event" | "ended">) {
  const { info } = event;
  return (
    <>
      {event.announcement && (
        <aside className="ev-announce" role="note" aria-label="主办方公告">
          <b>主办方公告</b>
          <p>{event.announcement}</p>
        </aside>
      )}
      <header>
        {info.keywords.length > 0 && (
          <ul className="ev-tags" aria-label="关键词">
            {info.keywords.map((word) => (
              <li key={word}>{word}</li>
            ))}
          </ul>
        )}
        <h1>{info.title}</h1>
        {info.subtitle && <p className="ev-lead">{info.subtitle}</p>}
        <Facts event={event} ended={ended} />
      </header>
      {info.description && (
        <div className="ev-about">
          <h2>活动简介</h2>
          {info.description.split(/\n+/).map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      )}
    </>
  );
}

function Highlights({ info }: EventDetails) {
  if (!info.highlights.length) return null;
  return (
    <div>
      <h2>活动亮点</h2>
      <ul className="ev-highlights">
        {info.highlights.map((item, index) => {
          const style = HIGHLIGHT_STYLES[index % HIGHLIGHT_STYLES.length]!;
          return (
            <li key={index} style={{ background: style.color }}>
              <PropIcon name={style.icon} />
              <b>{item.title}</b>
              {item.text && <span>{item.text}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Agenda({ info }: EventDetails) {
  if (!info.agenda.length) return null;
  return (
    <div>
      <h2>活动安排</h2>
      <ol className="ev-agenda">
        {info.agenda.map((item, index) => (
          <li key={index}>
            <time>{item.time}</time>
            <span>{item.title}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function About({ event }: EventSummary) {
  const { info, code } = event;
  return (
    <>
      <Highlights info={info} />
      <Agenda info={info} />
      {info.notes.length > 0 && (
        <div>
          <h2>参与须知</h2>
          <ul className="ev-notes">
            {info.notes.map((note, index) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="ev-invite">
        <div>
          <div className="ev-invite-label">
            {info.organizer_name ? `主办：${info.organizer_name} · ` : ""}邀请码
          </div>
          <div className="ev-invite-code">{code}</div>
        </div>
        <CopyButton value={code} />
      </div>
    </>
  );
}

function eventPanels({ event, activityPanel }: EventHomeProps, inside: boolean) {
  return {
    live: inside ? activityPanel : null,
    people: <PeopleSection code={event.code} />,
    about: <About event={event} />,
  };
}

function EventActions({ event, ended, url }: EventHomeProps) {
  return (
    <div className="ev-actions">
      <PosterDialog title={event.info.title} className="ev-ghost sky-press">
        <Poster id="share" {...invitationPoster(event, url)} />
      </PosterDialog>
      {!ended && <RosterClaim event={event} />}
      <JoinButton event={event} ended={ended} />
    </div>
  );
}

export function EventHome(props: EventHomeProps) {
  const { event } = props;
  if (event.status === "cancelled") {
    const { viewer } = event;
    const active = viewer?.state === "active";
    return (
      <CancelledEvent
        title={event.info.title}
        cancellation={active || waiting(viewer?.state) ? event.cancellation : undefined}
        eventId={active ? (viewer.event_id ?? undefined) : undefined}
        owner={viewer?.role === "organizer"}
        code={event.code}
      />
    );
  }
  return <PublishedEvent {...props} />;
}

function PublishedEvent(props: EventHomeProps) {
  const { event, url, embedded = false } = props;
  const Page = embedded ? "div" : "main";
  const { viewer, code } = event;
  const { manager } = memberAccess(viewer);
  const inside =
    !!viewer?.event_id && (viewer.state === "active" || (manager && viewer.state === null));
  const audience = !inside ? "public" : manager ? "organizer" : "members";
  return (
    <Page
      className="ev ev-frame"
      style={event.settings.artwork && skyStyle(event.settings.artwork)}
    >
      <PeopleProvider
        key={[code, viewer?.event_id, viewer?.state, audience, event.people_visibility].join(":")}
        code={code}
        audience={audience}
        visibility={event.people_visibility}
      >
        <EventTabs
          inside={inside}
          settings={event.settings}
          eventId={inside ? (viewer?.event_id ?? undefined) : undefined}
          organizer={manager}
          poster={
            <div className="ev-poster">
              <Poster id="main" {...invitationPoster(event, url)} />
            </div>
          }
          head={<EventHeading event={event} ended={props.ended} />}
          panels={eventPanels(props, inside)}
          actions={props.previewActions ?? <EventActions {...props} />}
        />
      </PeopleProvider>
    </Page>
  );
}
