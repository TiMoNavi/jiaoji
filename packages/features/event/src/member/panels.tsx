import { CloudState, SkyButton } from "@jiaoji/web-kit/sky";
import { ComponentPage } from "./entries";
import { destination } from "./destination";
import { RegistrationPanel } from "../enrollment/details";
import { About } from "../event-home";
import { PeopleProvider, PeopleSection } from "../people-orb";
import { memberAccess, peopleOpen } from "./access";
import { NotificationCenter } from "./news";
import { type Panel, panelTitle } from "./navigation";
import type { HomeActions, MemberPageProps } from "./types";
import { eventDate, localTime } from "./time";
import { Icon } from "./visuals";

type PanelProps = MemberPageProps &
  HomeActions & { panel: Panel; search?: string; back: () => void };

function Details({ home, event }: PanelProps) {
  const { starts_at: start, ends_at: end, location } = home.poster;
  const format = (stamp: string) => localTime(stamp, home.time_zone, true);
  return (
    <div className="mh-details">
      <h2>{home.poster.title}</h2>
      <dl className="mh-facts">
        <dt>时间</dt>
        <dd>
          {start ? format(start) : eventDate(home)}
          {start && end && " – " + format(end)}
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
      audience={memberAccess(event.viewer).manager ? "organizer" : "members"}
      visibility={event.people_visibility}
    >
      <PeopleSection code={event.code} />
    </PeopleProvider>
  );
}

function Content(props: PanelProps) {
  const { home, event, refresh, eventId, panel, renderActivities, back } = props;
  const target = destination(home, panel, props.search ?? "");
  if (target.status === "expired")
    return <CloudState role="status">这张海报已失效，请返回活动主页查看其他安排。</CloudState>;
  if (target.status === "closed")
    return <CloudState role="status">这个板块暂未开放，请返回主页查看其他安排。</CloudState>;
  if (target.status === "retry") return <RetryActivity refresh={refresh} />;
  if (target.status === "activity")
    return renderActivities(
      target.kind,
      target.id,
      home.time_zone,
      home.ended,
      target.exit,
      peopleOpen(home),
    );
  if (target.status === "widget")
    return (
      <ComponentPage
        kind={target.kind}
        eventId={eventId}
        instanceId={target.id}
        home={home}
        organizer={memberAccess(event.viewer).manager}
        settings={event.settings}
        onClose={back}
      />
    );
  return <OtherContent {...props} />;
}

function OtherContent(props: PanelProps) {
  const { home, open, refresh, eventId, panel, renderActivities, back } = props;
  switch (panel) {
    case "news":
      return (
        <NotificationCenter home={home} open={open} refresh={refresh} reconcile={props.reconcile} />
      );
    case "registration":
      return <RegistrationPanel eventId={eventId} ended={home.ended} back={back} />;
    case "announcement":
      return home.announcement ? (
        <p className="mh-copy">{home.announcement}</p>
      ) : (
        <CloudState>暂无公告</CloudState>
      );
    case "live":
      return renderActivities(
        undefined,
        undefined,
        home.time_zone,
        home.ended,
        undefined,
        peopleOpen(home),
      );
    case "members":
      return <Attendees {...props} />;
    default:
      return <Details {...props} />;
  }
}

export function Subpage(props: PanelProps) {
  return (
    <div className="mh-subpage">
      <header>
        <button className="sky-press" type="button" onClick={props.back}>
          <Icon name="back" size={18} />
          活动主页
        </button>
        <h1 tabIndex={-1} id="mh-view-title">
          {panelTitle(props.home, props.panel, props.search)}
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
    <CloudState>
      <SkyButton onClick={refresh}>暂时打不开，点此重试</SkyButton>
    </CloudState>
  );
}
