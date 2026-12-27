import { Uuid } from "@jiaoji/schema";
import { Album } from "../album";
import { RegistrationPanel } from "../enrollment/details";
import { About } from "../event-home";
import { PeopleProvider, PeopleSection } from "../people-orb";
import { Plaza } from "../plaza";
import { Feedback } from "./feedback";
import { NotificationCenter } from "./news";
import { type Panel, titleFor } from "./navigation";
import type { HomeActions, MemberPageProps } from "./types";
import { localTime } from "./time";
import { Icon } from "./visuals";

type PanelProps = MemberPageProps & HomeActions & { panel: Panel; back: () => void };

function Details({ home, event }: PanelProps) {
  const { starts_at: start, ends_at: end, location } = home.poster;
  const format = (stamp: string) => localTime(stamp, home.time_zone, true);
  return (
    <div className="mh-details">
      <h2>{home.poster.title}</h2>
      <dl className="mh-facts">
        <dt>时间</dt>
        <dd>
          {start ? format(start) : "待定"}
          {end && " – " + format(end)}
        </dd>
        <dt>地点</dt>
        <dd>{location || "待定"}</dd>
        {event.info.fee && (
          <>
            <dt>费用</dt>
            <dd>{event.info.fee}</dd>
          </>
        )}
      </dl>
      {home.announcement && (
        <p className="mh-announcement">
          <b>主办方公告</b>
          <br />
          {home.announcement}
        </p>
      )}
      <p>{event.info.description}</p>
      <About event={event} />
    </div>
  );
}

function Attendees({ event }: MemberPageProps) {
  return (
    <PeopleProvider
      code={event.code}
      audience={event.viewer?.role === "organizer" ? "organizer" : "members"}
      visibility={event.people_visibility}
    >
      <PeopleSection code={event.code} />
    </PeopleProvider>
  );
}

function Content(props: PanelProps) {
  const { home, event, open, refresh, eventId, panel, renderActivities } = props;
  const organizer = event.viewer?.role === "organizer";
  const moderator = organizer || event.viewer?.duties.includes("admin") === true;
  const slot = home.slots.find((item) => item.kind === panel);
  const exit = slot?.status === "closed" && slot.kind === "team" && exitBoardId();
  if (exit) return renderActivities("team", exit, home.time_zone, home.ended, true);
  if (slot?.status === "closed" || (panel === "album" && !home.plaza.album))
    return <p role="status">这个板块暂未开放，请返回主页查看其他安排。</p>;
  if (slot?.status === "unavailable") return <RetryActivity refresh={refresh} />;
  if (slot && slot.kind !== "plaza")
    return renderActivities(slot.kind, slot.activity?.activity_id, home.time_zone, home.ended);
  switch (panel) {
    case "news":
      return <NotificationCenter home={home} open={open} refresh={refresh} />;
    case "registration":
      if (organizer) return <p>你是这场活动的主办方，可以从管理活动查看报名情况。</p>;
      return <RegistrationPanel eventId={eventId} ended={home.ended} back={props.back} />;
    case "announcement":
      return <p className="mh-copy">{home.announcement || "暂无公告"}</p>;
    case "live":
      return renderActivities(undefined, undefined, home.time_zone, home.ended);
    case "plaza":
      return <Plaza eventId={eventId} organizer={moderator} canPost={home.plaza.can_post} />;
    case "album":
      return <Album eventId={eventId} />;
    case "members":
      return <Attendees {...props} />;
    case "feedback":
      return <Feedback eventId={eventId} />;
    default:
      return <Details {...props} />;
  }
}

export function Subpage(props: PanelProps) {
  return (
    <div className="mh-subpage">
      <header>
        <button type="button" onClick={props.back}>
          <Icon name="back" size={18} />
          活动主页
        </button>
        <h1 tabIndex={-1} id="mh-view-title">
          {titleFor(props.home, props.panel)}
        </h1>
      </header>
      <section className="mh-card" aria-labelledby="mh-view-title">
        <Content {...props} />
      </section>
    </div>
  );
}

function RetryActivity({ refresh }: Pick<PanelProps, "refresh">) {
  return (
    <button type="button" onClick={refresh}>
      暂时打不开，点此重试
    </button>
  );
}

/** 只有原队伍的明确链接才查询退出资格，普通关闭入口不请求板块数据。 */
function exitBoardId() {
  if (typeof location === "undefined") return;
  const target = Uuid.safeParse(new URLSearchParams(location.search).get("activity"));
  return target.success ? target.data.toLowerCase() : undefined;
}
