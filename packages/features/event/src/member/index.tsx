"use client";

import { loginUrl } from "@jiaoji/api-client";
import { useEffect } from "react";
import { IcebreakerPanel } from "../icebreaker";
import { finishAdmission } from "../invite-route";
import { memberAccess } from "./access";
import { useHome } from "./data";
import { Hero } from "./hero";
import { Guide } from "./guide";
import { Features, Tabs, Tools } from "./ports";
import { ScheduleCard } from "./schedule";
import { HomeNews } from "./news";
import { Subpage } from "./panels";
import { useNavigation } from "./navigation";
import type { HomeActions, HomeProps, MemberPageProps } from "./types";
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
        <section className="mh-card" role="alert">
          <h1>暂时打不开活动主页</h1>
          <p>{error}</p>
          {login ? (
            <a className="ev-primary" href={loginUrl(`/e/${code}`)}>
              重新登录
            </a>
          ) : (
            <button className="ev-primary" type="button" onClick={refresh}>
              重试
            </button>
          )}
          <a href="/events">查看我的活动</a>
        </section>
      ) : (
        <p role="status">正在查看活动进度…</p>
      )}
    </main>
  );
}

function Questions({ home, open }: HomeProps) {
  return home.assistants?.activity && !home.ended ? (
    <button type="button" onClick={() => open("ask")}>
      活动问答
    </button>
  ) : null;
}

function More({ home, event, open }: MemberPageProps & HomeActions) {
  const { participant, manager } = memberAccess(event.viewer);
  return (
    <nav className="mh-more" aria-label="更多活动信息">
      <button type="button" onClick={() => open("intro")}>
        活动详情
      </button>
      {participant && (
        <button type="button" onClick={() => open("registration")}>
          我的报名
        </button>
      )}
      <Questions home={home} open={open} />
      {home.plaza.album && (
        <button type="button" onClick={() => open("album")}>
          相册
        </button>
      )}
      {(manager || event.people_visibility !== "organizer") && (
        <button type="button" onClick={() => open("members")}>
          参加者
        </button>
      )}
      {participant && home.ended && (
        <button type="button" onClick={() => open("feedback")}>
          活动反馈
        </button>
      )}
      {manager && (
        <button type="button" onClick={() => open("manage")}>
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
        <div className="mh-primary">
          <Guide home={home} open={open} />
          <Features home={home} open={open} />
          <Tools home={home} open={open} />
        </div>
        <div className="mh-aside">
          <HomeNews home={home} open={open} refresh={refresh} />
          <ScheduleCard home={home} open={open} />
          {home.issues.length > 0 && (
            <div role="status" className="mh-warning">
              部分信息暂时无法显示。
              <button type="button" onClick={refresh}>
                重新加载
              </button>
            </div>
          )}
          <More {...props} />
        </div>
      </div>
    </>
  );
}

export function MemberHomePage(props: MemberPageProps) {
  useEffect(() => finishAdmission(props.event.code), [props.event.code]);
  const state = useHome(props.eventId);
  const { home, refresh } = state;
  const { panel: requested, open, back, ice, closeIce } = useNavigation(home, refresh);
  const personal = requested === "registration" || requested === "feedback";
  const panel = personal && !memberAccess(props.event.viewer).participant ? null : requested;
  useEffect(() => {
    window.scrollTo(0, 0);
    if (panel && home) document.getElementById("mh-view-title")?.focus();
  }, [panel, !!home]);
  if (!home) return <Waiting {...state} code={props.event.code} />;
  const shared = { ...props, home, open, refresh };
  return (
    <main className="ev mh" data-event-id={home.event_id}>
      <div className="mh-shell">
        {panel ? (
          <Subpage {...shared} panel={panel} key={panel} back={back} />
        ) : (
          <Dashboard {...shared} />
        )}
      </div>
      <Tabs eventId={home.event_id} open={open} onHome={!panel} back={back} />
      {ice && <IcebreakerPanel onClose={closeIce} />}
    </main>
  );
}
