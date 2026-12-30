"use client";

import type { ActivityPresetIssue, OwnedEvent, PhaseSchedule } from "@jiaoji/schema";
import { useEffect, useState, type ComponentType } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { useOrganizerMemberCount } from "@jiaoji/web-kit/components/flow/workspace-page";
import { EventForm } from "./event-form";
import { LoginPrompt } from "./shell";
import { ReportPanel } from "./report-panel";
import { RosterManager } from "./roster-manage";
import { useRoster } from "./roster-data";
import { Members, RegistrationFormManager } from "./manage/members";
import { SharePanel, Visibility, Announcement } from "./manage/communication";
import { Registration, Sections, type EventEditorProps } from "./manage/settings";
import { MoreActions } from "./manage/actions";
import { OrganizerOverview } from "./manage/overview";
import { eventStage, type Setup } from "./manage/overview-model";
import { useTimeline } from "./manage/timeline";
import { ControlDesk } from "./manage/desk";
import { useOrganizerUpdates, useReload, useSetupChanges, type PanelSummary } from "./manage/live";
import { useResource } from "./manage/resources";
import "./manage/organizer.css";

export function CreateEvent() {
  const { loading, login, error, load } = useResource("/account/me");
  if (loading) return <p role="status">正在加载…</p>;
  if (login) return <LoginPrompt returnTo="/organizer/new/form" />;
  if (error) return <Recovery error={error} retry={load} />;
  return (
    <div className="ap-stack">
      <h1>创建活动</h1>
      <EventForm
        event={null}
        onSaved={(event) => window.location.assign("/organizer/" + event.id)}
      />
    </div>
  );
}

type ManagerProps = {
  id: string;
  ActivityManager: ComponentType<{
    eventId: string;
    event?: OwnedEvent;
    schedule?: PhaseSchedule;
    issues?: readonly Pick<ActivityPresetIssue, "activity_id" | "message">[];
    onChange?: () => void;
    revision?: number;
    enrollment?: number;
    onSummary?: (rows: PanelSummary[]) => void;
  }>;
  ReportsManager?: ComponentType<{ eventId: string; settings?: OwnedEvent["settings"] }>;
};

type DashboardProps = ManagerProps & EventEditorProps & { load: () => void };

function Recovery({ error, retry }: { error: string; retry: () => void }) {
  return (
    <section className="ap-card org-stack">
      <p role="alert" className="ev-error">
        {error}
      </p>
      <div className="org-row">
        <button type="button" className="ev-ghost" onClick={retry}>
          重新读取
        </button>
        <a href="/events">返回我的活动</a>
      </div>
    </section>
  );
}

async function continueEventChat(event: OwnedEvent) {
  const signal = AbortSignal.timeout(15000);
  const [chat, account] = await Promise.all([
    api<{ id: string }>("/events/" + event.id + "/conversation", "POST", undefined, signal),
    api<{ id: string }>("/account/me", "GET", undefined, signal),
  ]);
  localStorage.setItem(
    "jiaoji-event-chat-target",
    JSON.stringify({
      eventId: event.id,
      conversationId: chat.id,
      ask: "我想继续修改这场已发布的活动，请先读取当前活动内容。",
    }),
  );
  localStorage.setItem(
    "jiaoji-agent:event:" + account.id,
    JSON.stringify({ conversationId: chat.id, entries: [], round: 0 }),
  );
  window.location.assign("/organizer/new");
}

function ContinueEditing({ event }: { event: OwnedEvent }) {
  const [error, show] = useState("");
  const [busy, waiting] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ap-link"
        disabled={busy}
        onClick={() => {
          waiting(true);
          void continueEventChat(event).catch((reason) => {
            show(errorText(reason));
            waiting(false);
          });
        }}
      >
        {busy ? "正在打开…" : "AI 对话修改"}
      </button>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </>
  );
}

function EventHeading({ event, ended, pending }: Workspace) {
  const time = describeTime(event.info.starts_at, event.info.ends_at);
  const caption = [
    event.info.starts_at ? time.date + " " + time.hours + "（北京时间）" : "",
    event.info.location,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <header className="ap-dash-head" id="event-top">
      <div className="ap-dash-title">
        <span className="org-eyebrow">活动管理 · {event.is_owner ? "创建者" : "管理员"}</span>
        <h1>{event.info.title || "还没起名字的活动"}</h1>
        <p>{caption || "待填写时间和地点"}</p>
      </div>
      <div className="org-row">
        {event.status === "published" && !ended && <ContinueEditing event={event} />}
        {!ended && !pending && (
          <a className="ev-ghost" href="#event-edit">
            编辑活动
          </a>
        )}
        <a className="ap-link" href="/events">
          我的活动
        </a>
      </div>
    </header>
  );
}

function SettingsNav({ event, ended, ReportsManager }: Workspace) {
  const published = event.status === "published";
  return (
    <nav className="ap-settings-nav" aria-label="活动管理设置">
      <a href="#event-now">现在</a>
      <a href="#event-timeline">活动步骤</a>
      <a href="#event-activities">现场</a>
      {!ended && <a href="#event-assistant">活动助手</a>}
      {!ended && <a href="#event-entries">主页入口</a>}
      <a href="#event-overview">总览</a>
      {published && <a href="#event-members">成员</a>}
      <a href="#event-roster">名单</a>
      <a href="#event-questions">报名问卷</a>
      {published && ReportsManager && <a href="#event-moderation">举报处理</a>}
      {published && <a href="#event-report">数据与导出</a>}
      {event.code && <a href="#event-invite">邀请</a>}
      {!ended && <a href="#event-registration">报名</a>}
      {!ended && <a href="#event-content">广场与相册</a>}
      {published && !ended && <a href="#event-announcement">公告</a>}
      {!ended && <a href="#event-visibility">名单权限</a>}
      {event.is_owner && <a href="#event-actions">复制与管理</a>}
    </nav>
  );
}

function useStage(event: OwnedEvent) {
  const [now, change] = useState(() => Date.now());
  const { starts_at, ends_at } = event.info;
  useEffect(() => {
    const boundary = [starts_at, ends_at]
      .map((value) => Date.parse(value ?? ""))
      .find((ms) => ms > now);
    if (!boundary || event.status === "draft") return;
    const wait = Math.max(0, Math.min(boundary - Date.now() + 100, 2_147_000_000));
    const handle = window.setTimeout(() => change(Date.now()), wait);
    return () => clearTimeout(handle);
  }, [now, starts_at, ends_at, event.status]);
  return eventStage(event, Math.max(now, Date.now()));
}

function useWorkspace(props: DashboardProps) {
  const { event } = props;
  useOrganizerMemberCount(event.id, event.member_count);
  const setup = useResource<Setup>("/events/" + event.id + "/setup");
  const roster = useRoster(event.id);
  const timeline = useTimeline(event);
  const byTime = useStage(event);
  const stage = timeline.data?.ended ? "已结束" : byTime;
  const ended = stage === "已结束";
  const pending = setup.data?.state === "pending";
  const live = useOrganizerUpdates(event.id);
  const versions = live.versions;
  useReload(versions.event + versions.enrollment, props.load);
  useReload(versions.event, timeline.refresh);
  useReload(versions.event, setup.refresh);
  useReload(versions.enrollment, roster.refresh);
  useSetupChanges(live.boards, setup.refresh);
  return { ...props, setup, roster, timeline, stage, ended, pending, live };
}

export type Workspace = ReturnType<typeof useWorkspace>;

function Operations({ event, load, ReportsManager, roster, live }: Workspace) {
  const published = event.status === "published";
  const { activity, enrollment, event: settings } = live.versions;
  return (
    <div className="act-list">
      {published && <Members event={event} onChange={load} revision={live.versions.enrollment} />}
      <RosterManager event={event} roster={roster} />
      <RegistrationFormManager event={event} />
      {published && ReportsManager && (
        <div id="event-moderation">
          <ReportsManager eventId={event.id} settings={event.settings} />
        </div>
      )}
      {published && <ReportPanel eventId={event.id} revision={activity + enrollment + settings} />}
    </div>
  );
}

function OrganizerSettings({ event, roster, onChange, ended }: Workspace) {
  const edit = { event, onChange };
  return (
    <aside className="ap-dash-side">
      {event.code && <SharePanel {...edit} code={event.code} ended={ended} />}
      {!ended && (
        <>
          <Registration {...edit} roster={roster} />
          <Sections {...edit} />
          {event.status === "published" && <Announcement {...edit} />}
          <Visibility {...edit} />
        </>
      )}
    </aside>
  );
}

function useEditorVisibility() {
  const [open, toggle] = useState(false);
  useEffect(() => {
    function follow() {
      if (window.location.hash === "#event-edit") toggle(true);
    }
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const flip = () => {
    if (open && window.location.hash === "#event-edit")
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
    toggle(!open);
  };
  return { open, flip };
}

function EditEvent({ event, onChange, roster }: Workspace) {
  const { open, flip } = useEditorVisibility();
  const [saved, mark] = useState(false);
  return (
    <section id="event-edit" className="ap-card org-stack">
      <div className="org-heading">
        <h2>活动资料</h2>
        <button className="ap-link" type="button" aria-expanded={open} onClick={flip}>
          {open ? "收起编辑" : "修改资料"}
        </button>
      </div>
      {open && (
        <EventForm
          event={event}
          roster={roster}
          onSaved={(savedEvent) => {
            onChange(savedEvent);
            mark(true);
          }}
        />
      )}
      {saved && (
        <a className="ap-link" href="#event-top">
          资料已保存，返回总览核对
        </a>
      )}
    </section>
  );
}

function useInitialAnchor(ready: boolean) {
  const [initial] = useState(() => window.location.hash.slice(1));
  useEffect(() => {
    if (!ready || !initial.startsWith("event-") || window.location.hash !== "#" + initial) return;
    const frame = window.requestAnimationFrame(() =>
      document.getElementById(initial)?.scrollIntoView(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [initial, ready]);
}

function Dashboard(props: DashboardProps) {
  const state = useWorkspace(props);
  const { event, onChange, stage, ended, pending } = state;
  useInitialAnchor(!!state.setup.data || !!state.setup.error);
  return (
    <div className="ap-dash organizer">
      <EventHeading {...state} />
      {!pending && <SettingsNav {...state} />}
      {!pending && <ControlDesk {...state} />}
      <OrganizerOverview {...state} />
      {!pending && (
        <div className="ap-dash-grid">
          <Operations {...state} />
          <OrganizerSettings {...state} />
        </div>
      )}
      {!ended && !pending && <EditEvent {...state} />}
      <MoreActions event={event} onChange={onChange} stage={stage} />
      <a className="ap-link" href="#event-top">
        回到活动总览 ↑
      </a>
    </div>
  );
}

export function ManageEvent(props: ManagerProps) {
  return <ManagedWorkspace key={props.id} {...props} />;
}

function ManagedWorkspace(props: ManagerProps) {
  const state = useResource<OwnedEvent>("/events/" + props.id);
  if (state.login) return <LoginPrompt returnTo={"/organizer/" + props.id} />;
  if (state.error && !state.data) return <Recovery error={state.error} retry={state.load} />;
  const event = state.data;
  if (!event || event.id.toLowerCase() !== props.id.toLowerCase())
    return (
      <p role="status" className="ap-loading">
        正在加载活动管理…
      </p>
    );
  return (
    <>
      {state.error && (
        <p role="alert" className="ev-error">
          暂未读到最新设置，{state.error}{" "}
          <button className="ap-link" onClick={state.refresh}>
            重新读取
          </button>
        </p>
      )}
      <Dashboard
        key={event.id + String(event.is_owner)}
        {...props}
        event={event}
        onChange={state.replace}
        load={state.refresh}
      />
    </>
  );
}
