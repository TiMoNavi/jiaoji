"use client";
import type { OwnedEvent } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import type { ComponentType } from "react";
import { ReportPanel } from "./report-panel";
import { RosterManager } from "./roster-manage";
import { useRoster, type RosterState } from "./roster-data";
import { policyHints } from "./enrollment-rules";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { EventForm } from "./event-form";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { Poster } from "./poster";
import { PosterDialog } from "./poster-dialog";
import { LoginPrompt } from "./shell";
import { Members } from "./manage/members";
import { SharePanel, Visibility, Announcement } from "./manage/communication";
import { Registration, Sections } from "./manage/settings";
import { MoreActions } from "./manage/actions";

export function CreateEvent() {
  const [checked, setChecked] = useState<"loading" | "in" | "out">("loading");

  // 没登录就先让人登录，免得填完一长串才发现存不了
  useEffect(() => {
    api("/account/me").then(
      () => setChecked("in"),
      () => setChecked("out"),
    );
  }, []);

  if (checked === "loading") return <p role="status">正在加载…</p>;
  if (checked === "out") return <LoginPrompt returnTo="/organizer/new/form" />;
  return (
    <div className="ap-stack">
      <h1>创建活动</h1>
      <EventForm
        event={null}
        onSaved={(event) => window.location.assign(`/organizer/${event.id}`)}
      />
    </div>
  );
}

type ManagerProps = {
  id: string;
  ActivityManager: ComponentType<{ eventId: string }>;
};

type DashboardProps = {
  event: OwnedEvent;
  load: () => void;
  setEvent: (event: OwnedEvent) => void;
  ActivityManager: ManagerProps["ActivityManager"];
};

function useManagedEvent(id: string) {
  const [event, setEvent] = useState<OwnedEvent | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<OwnedEvent>(`/events/${id}`).then(setEvent, (failure) => {
        if (failure instanceof ApiFailure && failure.code === "unauthorized") setSignedOut(true);
        else setError(errorText(failure));
      }),
    [id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return { event, setEvent, load, signedOut, error };
}

async function continueEventChat(event: OwnedEvent) {
  try {
    const [chat, account] = await Promise.all([
      api<{ id: string }>(`/events/${event.id}/conversation`, "POST"),
      api<{ id: string }>("/account/me"),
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
      `jiaoji-agent:event:${account.id}`,
      JSON.stringify({ conversationId: chat.id, entries: [], round: 0 }),
    );
    window.location.assign("/organizer/new");
  } catch (failure) {
    window.alert(failure instanceof Error ? failure.message : "打开活动对话失败");
  }
}

function QuickActions({ event }: { event: OwnedEvent }) {
  return (
    <div className="ap-dash-actions">
      <a className="ev-ghost" href={`/e/${event.code}`}>
        查看主页
      </a>
      <button type="button" className="ev-ghost" onClick={() => continueEventChat(event)}>
        AI 对话修改
      </button>
      <PosterDialog title={event.info.title} label="分享海报" className="ev-primary">
        <Poster
          id="share"
          eventId={event.id}
          posterId={event.settings.poster_id}
          info={event.info}
          code={event.code}
          url={`${window.location.origin}/e/${event.code}`}
        />
      </PosterDialog>
    </div>
  );
}

function EventHeading({ event }: { event: OwnedEvent }) {
  const published = event.status === "published";
  const time = describeTime(event.info.starts_at, event.info.ends_at);
  return (
    <header className="ap-dash-head">
      <div className="ap-dash-title">
        <span className="ap-badge" data-state={published ? "active" : "draft"}>
          {published ? "已发布" : "草稿"}
        </span>
        <h1>{event.info.title || "还没起名字的活动"}</h1>
        <p>
          {[event.info.starts_at ? `${time.date} ${time.hours}` : "", event.info.location]
            .filter(Boolean)
            .join(" · ") || "时间和地点还没填"}
        </p>
      </div>
      {event.code && <QuickActions event={event} />}
    </header>
  );
}

function EventStatistics({ event }: { event: OwnedEvent }) {
  const capacity = event.info.capacity;
  return (
    <div className="ap-stats">
      <div>
        <small>已报名</small>
        <b>{event.member_count}</b>
        <span>{capacity ? `名额 ${capacity} 人` : "不限名额"}</span>
      </div>
      <div data-alert={event.pending_count > 0 || undefined}>
        <small>待审批</small>
        <b>{event.pending_count}</b>
        <span>{policyHints[event.join_policy]}</span>
      </div>
      <div>
        <small>邀请码</small>
        <b className="ap-stats-code">{event.code}</b>
        <span>印在海报和二维码上</span>
      </div>
    </div>
  );
}

function SettingsNav() {
  return (
    <nav className="ap-settings-nav" aria-label="活动管理设置">
      <a href="#event-activities">现场</a>
      <a href="#event-members">成员</a>
      <a href="#event-roster">名单</a>
      <a href="#event-report">数据</a>
      <a href="#event-invite">邀请</a>
      <a href="#event-registration">报名</a>
      <a href="#event-content">活动内容</a>
      <a href="#event-announcement">公告</a>
      <a href="#event-visibility">名单权限</a>
    </nav>
  );
}

function PublishedDashboard({
  event,
  ActivityManager,
  load,
  setEvent,
  code,
  roster,
}: DashboardProps & { code: string; roster: RosterState }) {
  return (
    <div className="ap-dash-grid">
      <div className="act-list">
        <ActivityManager eventId={event.id} />
        <Members event={event} onChange={load} />
        <RosterManager event={event} roster={roster} />
        <ReportPanel eventId={event.id} version={`${event.member_count}-${event.pending_count}`} />
      </div>
      <aside className="ap-dash-side">
        <SettingsNav />
        <SharePanel event={event} code={code} onChange={setEvent} />
        <Registration event={event} onChange={setEvent} roster={roster} />
        <Sections event={event} onChange={setEvent} />
        <Announcement event={event} onChange={setEvent} />
        <Visibility event={event} onChange={setEvent} />
      </aside>
    </div>
  );
}

function Dashboard(props: DashboardProps) {
  const { event, setEvent } = props;
  const roster = useRoster(event.id);
  const published = event.status === "published";
  return (
    <div className="ap-dash">
      <EventHeading event={event} />
      {published && <EventStatistics event={event} />}
      {published && event.code ? (
        <PublishedDashboard {...props} code={event.code} roster={roster} />
      ) : (
        <>
          <p className="ap-dash-note">先导入名单或继续编辑。发布后会出现邀请码、成员和报名情况。</p>
          <RosterManager event={event} roster={roster} />
        </>
      )}

      <MoreActions event={event} onChange={setEvent} />

      <details className="ap-card ap-dash-edit" open={!published}>
        <summary>
          <b>编辑活动信息</b>
          <span>名称、简介、时间地点、报名方式和更多栏目</span>
        </summary>
        <EventForm event={event} onSaved={setEvent} roster={roster} />
      </details>
    </div>
  );
}

/**
 * 主办方的活动管理页：顶部是活动和常用操作，一行数字，左边成员，右边邀请和名单可见范围，最下面编辑活动信息。
 * 视觉跟工作台一致：彩光背景上的半透明卡片，不画重边框。
 */
export function ManageEvent({ id, ActivityManager }: ManagerProps) {
  const { event, load, setEvent, signedOut, error } = useManagedEvent(id);
  if (signedOut) return <LoginPrompt returnTo={`/organizer/${id}`} />;
  if (error) {
    return (
      <p role="alert" className="ev-error">
        {error}
      </p>
    );
  }
  if (!event)
    return (
      <p role="status" className="ap-loading">
        正在加载…
      </p>
    );
  return (
    <Dashboard
      key={event.id}
      event={event}
      setEvent={setEvent}
      load={load}
      ActivityManager={ActivityManager}
    />
  );
}
