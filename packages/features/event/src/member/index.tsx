"use client";

import { loginUrl } from "@jiaoji/api-client";
import { useEffect } from "react";
import { blockDefinition } from "@jiaoji/schema";
import { blockProp, CloudState, PropIcon, SkyButton, skyStyle } from "@jiaoji/web-kit/sky";
import { ComponentPage, moduleFor, secondaryEntries } from "./entries";
import { CancelledEvent } from "../event-cancelled";
import { finishAdmission } from "../invite-route";
import { rememberPoster } from "../poster-route";
import { memberAccess } from "./access";
import { useHome } from "./data";
import { Hero, memberArtwork } from "./hero";
import { Guide } from "./guide";
import { Features, Tabs, Tools } from "./ports";
import { ScheduleCard } from "./schedule";
import { HomeNews } from "./news";
import { Subpage } from "./panels";
import { useNavigation } from "./navigation";
import type { HomeActions, MemberPageProps } from "./types";
import "./home.css";
import "./poster.css";
import "./guide.css";
import "./ports.css";
import "./panels.css";

export type { EntranceProps } from "./types";

function Waiting({ error, login, refresh, code }: ReturnType<typeof useHome> & { code: string }) {
  return (
    <main className="ev mh mh-wait">
      {error ? (
        <CloudState className="mh-card" role="alert">
          <h1>暂时打不开活动主页</h1>
          <p>{error}</p>
          {login ? (
            <a
              className="sky-button"
              href={loginUrl(`/e/${code}`)}
              onClick={() => rememberPoster(code)}
            >
              重新登录
            </a>
          ) : (
            <SkyButton onClick={refresh}>重试</SkyButton>
          )}
          <a href="/events">查看我的活动</a>
        </CloudState>
      ) : (
        <CloudState pose="find" role="status">
          正在查看活动进度…
        </CloudState>
      )}
    </main>
  );
}

function More({ home, event, open }: MemberPageProps & HomeActions) {
  const { participant, manager } = memberAccess(event.viewer);
  return (
    <nav className="mh-more" aria-label="更多活动信息">
      <button type="button" className="sky-press" onClick={() => open("intro")}>
        <PropIcon name="book" />
        活动详情
      </button>
      {participant && (
        <button type="button" className="sky-press" onClick={() => open("registration")}>
          <PropIcon name="form" />
          我的报名
        </button>
      )}
      {(manager || event.people_visibility !== "organizer") && (
        <button type="button" className="sky-press" onClick={() => open("members")}>
          <PropIcon name="team" />
          参加者
        </button>
      )}
      {secondaryEntries(home).map((key) => {
        const spec = moduleFor(key);
        if (!spec?.menu || (spec.participantOnly && !participant)) return null;
        return (
          <button key={key} type="button" className="sky-press" onClick={() => open(key)}>
            <PropIcon name={blockProp(key)} />
            {blockDefinition(key).label}
          </button>
        );
      })}
      {manager && (
        <button type="button" className="sky-press" onClick={() => open("manage")}>
          <PropIcon name="pencil" />
          管理活动
        </button>
      )}
    </nav>
  );
}

function Dashboard(props: MemberPageProps & HomeActions) {
  const { home, open, refresh } = props;
  return (
    <>
      <Hero {...props} />
      <div className="mh-body">
        <Guide home={home} open={open} />
        <Features home={home} open={open} />
        <Tools home={home} open={open} />
        <HomeNews home={home} open={open} refresh={refresh} reconcile={props.reconcile} />
        <ScheduleCard home={home} open={open} />
        {home.issues.length > 0 && (
          <CloudState compact role="status" className="mh-warning">
            部分信息暂时无法显示。
            <button type="button" onClick={refresh}>
              重新加载
            </button>
          </CloudState>
        )}
        <More {...props} />
      </div>
    </>
  );
}

export function MemberHomePage(props: MemberPageProps) {
  useEffect(() => finishAdmission(props.event.code), [props.event.code]);
  const state = useHome(props.eventId);
  const { home } = state;
  if (!home) return <Waiting {...state} code={props.event.code} />;
  if (home.status === "cancelled")
    return (
      <CancelledEvent
        title={home.poster.title}
        eventId={home.event_id}
        cancellation={home.cancellation}
        code={props.event.code}
        owner={props.event.viewer?.role === "organizer"}
      />
    );
  return (
    <MemberContent {...props} home={home} refresh={state.refresh} reconcile={state.reconcile} />
  );
}

function MemberContent(props: MemberPageProps & Omit<HomeActions, "open">) {
  const { home, refresh } = props;
  const { panel: requested, search, open, back, dialog, close } = useNavigation(home, refresh);
  const personal =
    requested === "registration" || (requested && moduleFor(requested)?.participantOnly);
  const panel = personal && !memberAccess(props.event.viewer).participant ? null : requested;
  useEffect(() => {
    window.scrollTo(0, 0);
    if (panel) document.getElementById("mh-view-title")?.focus();
  }, [panel, search]);
  const shared = { ...props, open };
  return (
    <main className="ev mh" data-event-id={home.event_id} style={skyStyle(memberArtwork(props))}>
      <div className="mh-shell">
        {panel ? (
          <Subpage {...shared} panel={panel} search={search} key={panel + search} back={back} />
        ) : (
          <Dashboard {...shared} />
        )}
      </div>
      <Tabs home={home} open={open} onHome={!panel} back={back} />
      {dialog && (
        <ComponentPage
          kind={dialog.kind}
          instanceId={dialog.id}
          home={home}
          eventId={home.event_id}
          organizer={memberAccess(props.event.viewer).manager}
          settings={props.event.settings}
          onClose={close}
        />
      )}
    </main>
  );
}
