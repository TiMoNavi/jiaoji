"use client";

import type { ActivityPresetIssue, OwnedEvent, PhaseSchedule } from "@jiaoji/schema";
import type { ComponentType } from "react";
import { CloudState, skyStyle } from "@jiaoji/web-kit/sky";
import { useOrganizerMemberCount } from "@jiaoji/web-kit/components/flow/workspace-page";
import { EventForm } from "./event-form";
import { useEventTime } from "./event-clock";
import { LoginPrompt } from "./shell";

import { useRoster } from "./roster-data";
import { People, useRosterNavigation } from "./manage/participants";
import { ConsoleSettings, type EventEditorProps } from "./manage/settings";
import { OrganizerOverview } from "./manage/overview";
import { eventStage, type Setup } from "./manage/overview-model";
import { useTimeline } from "./manage/timeline";
import { ControlDesk } from "./manage/desk";
import { useOrganizerUpdates, useReload, useSetupChanges, type PanelSummary } from "./manage/live";
import { useResource } from "./manage/resources";
import { useDestination } from "./manage/navigation";
import { ConsoleHeader, ConsoleNav, hostArtwork } from "./manage/ui";
import "./manage/organizer.css";
import "./manage/console.css";
import "./manage/navigation.css";

export function CreateEvent() {
  const { loading, login, error, load, data } = useResource<{ id: string }>("/account/me");
  if (loading) return <CloudState role="status">正在加载…</CloudState>;
  if (login) return <LoginPrompt returnTo="/organizer/new/form" />;
  if (error) return <Recovery error={error} retry={load} />;
  return (
    <EventForm
      event={null}
      {...{ accountId: data?.id }}
      onSaved={(event) => window.location.assign("/organizer/" + event.id)}
    />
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
  ReportsManager?: ComponentType<{
    eventId: string;
    settings?: OwnedEvent["settings"];
    revision?: number;
  }>;
};

type DashboardProps = ManagerProps & EventEditorProps & { load: () => void };

function Recovery({ error, retry }: { error: string; retry: () => void }) {
  return (
    <CloudState className="sky-card">
      <p role="alert" className="ev-error">
        {error}
      </p>
      <div className="org-row console-recover">
        <button type="button" className="ev-ghost" onClick={retry}>
          重新读取
        </button>
        <a href="/events">返回我的活动</a>
      </div>
    </CloudState>
  );
}

function useWorkspace(props: DashboardProps) {
  const { event } = props;
  const byTime = eventStage(event, useEventTime(event));
  useOrganizerMemberCount(event.id, event.member_count, event, byTime);
  const setup = useResource<Setup>("/events/" + event.id + "/setup");
  const roster = useRoster(event.id);
  const timeline = useTimeline(event);
  const route = useDestination();
  const stage = event.status === "published" && timeline.data?.ended ? "已结束" : byTime;
  const ended = stage === "已结束" || stage === "已取消";
  const pending = setup.data?.state === "pending";
  const live = useOrganizerUpdates(event.id);
  const versions = live.versions;
  useReload(versions.event + versions.enrollment, props.load);
  useReload(versions.event, timeline.refresh);
  // 成员离场或重新入场也会影响板块是否配置完整，例如原来的评委资格失效。
  useReload(versions.event + versions.activity + versions.enrollment, setup.refresh);
  useReload(versions.enrollment, roster.refresh);
  useRosterNavigation(route, event.status, roster.refresh);
  useSetupChanges(live.boards, setup.refresh);
  return { ...props, setup, roster, timeline, stage, ended, pending, live, route };
}

export type Workspace = ReturnType<typeof useWorkspace>;

function ConsolePage(state: Workspace) {
  const { route, pending } = state;
  if (pending && route.tab !== "settings") return <OrganizerOverview {...state} />;
  switch (route.tab) {
    case "home":
      return <OrganizerOverview {...state} />;
    case "people":
      return <People {...state} />;
    case "live":
      return <ControlDesk {...state} />;
    case "settings":
      return <ConsoleSettings {...state} />;
  }
}

function Dashboard(props: DashboardProps) {
  const state = useWorkspace(props);
  const { live, route, event } = state;
  return (
    <div className="organizer host-surface console sky-motion" style={skyStyle(hostArtwork(event))}>
      <ConsoleHeader {...state} />
      <ConsoleNav {...state} />
      <div className="console-body" key={route.tab} data-tab={route.tab}>
        <ConsolePage {...state} />
        {live.status === "degraded" && (
          <CloudState role="status" compact>
            即时更新暂时中断，正在自动重连，期间会定时刷新。
          </CloudState>
        )}
      </div>
      <div className="console-connection">
        {event.is_owner ? "创建者" : "管理员"} ·{" "}
        {live.status === "live"
          ? "即时更新"
          : live.status === "connecting"
            ? "正在连接"
            : "正在重连"}
      </div>
    </div>
  );
}

export function ManageEvent(props: ManagerProps) {
  return <ManagedWorkspace key={props.id} {...props} />;
}

function ManagedWorkspace(props: ManagerProps) {
  const state = useResource<OwnedEvent>("/events/" + props.id);
  if (state.login)
    return (
      <LoginPrompt
        returnTo={"/organizer/" + props.id + window.location.search + window.location.hash}
      />
    );
  if (state.error && !state.data) return <Recovery error={state.error} retry={state.load} />;
  const event = state.data;
  if (!event || event.id.toLowerCase() !== props.id.toLowerCase())
    return <CloudState role="status">正在加载活动管理…</CloudState>;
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
