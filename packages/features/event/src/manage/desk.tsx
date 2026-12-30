import { useEffect, useRef, useState } from "react";
import type { Workspace } from "../manage";
import { AssistantPanel } from "./assistant";
import { Entries } from "./entries";
import { Timeline, TimelineNow } from "./timeline";
import { timeField } from "./timeline-model";
import { captions } from "./timeline-options";
import { spanText } from "./timeline-rows";
import type { PanelSummary } from "./live";
import "./desk.css";

const connection = { connecting: "正在连接", live: "即时更新", degraded: "更新可能慢一点" };

function NowStep({ timeline, event, ended }: Workspace) {
  const plan = timeline.data;
  const current =
    plan &&
    captions(plan.phases, (step) => step.label).find((step) => step.id === plan.current_phase);
  const caption =
    event.status === "draft"
      ? "尚未发布"
      : ended
        ? "活动已结束"
        : plan?.in_gap
          ? "自由交流"
          : "等待开始";
  const span =
    current &&
    plan &&
    spanText(
      timeField(current.starts_at, plan.time_zone),
      timeField(current.until, plan.time_zone),
    );
  return (
    <div className="desk-step">
      <h2>{ended ? caption : (current?.caption ?? caption)}</h2>
      {!ended && span && <small>{span}</small>}
    </div>
  );
}

function useRecent(boards: PanelSummary[]) {
  const previous = useRef<PanelSummary[]>([]);
  const [recent, show] = useState<string[]>([]);
  useEffect(() => {
    const old = new Map(previous.current.map((item) => [item.id, item]));
    previous.current = boards;
    const changes = boards.filter(
      (item) => old.has(item.id) && old.get(item.id)?.detail !== item.detail,
    );
    if (changes.length)
      show((current) => [...new Set([...changes.map((item) => item.id), ...current])].slice(0, 4));
  }, [boards]);
  return recent;
}

function Totals({ event, live }: Workspace) {
  const recent = useRecent(live.boards);
  const boards = captions(live.boards, (item) => item.title).filter((item) => item.open);
  const rank = (id: string) => (recent.indexOf(id) < 0 ? Infinity : recent.indexOf(id));
  const visible = boards.sort((a, b) => rank(a.id) - rank(b.id)).slice(0, 2);
  return (
    <dl className="desk-totals">
      <div>
        <dt>已入场</dt>
        <dd>{event.member_count}</dd>
      </div>
      {visible.map((item) => (
        <div key={item.id}>
          <dt>{item.caption}</dt>
          <dd>{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

function Now(workspace: Workspace) {
  const { event, live, timeline, ended, setup } = workspace;
  const issueCount = setup.data?.issues.length ?? 0;
  return (
    <section className="ap-card org-stack desk-now" id="event-now" aria-label="现在">
      <div className="org-heading">
        <span className="desk-now-tag">现在</span>
        <span role="status" className="desk-status" data-status={live.status}>
          {connection[live.status]}
        </span>
      </div>
      <NowStep {...workspace} />
      <Totals {...workspace} />
      {!ended && <TimelineNow event={event} state={timeline} compact />}
      {event.pending_count > 0 && (
        <a className="desk-task" href="#event-members">
          有 {event.pending_count} 个入场申请等你处理
        </a>
      )}
      {issueCount > 0 && (
        <a className="desk-task" href="#event-activities">
          有 {issueCount} 项现场设置待完善
        </a>
      )}
      {live.status === "degraded" && <small>正在自动重连，期间会定时读取最新数据。</small>}
    </section>
  );
}

function Workbench({ event, onChange, ActivityManager, live, setup, timeline, ended }: Workspace) {
  const { activity, event: settings, enrollment } = live.versions;
  return (
    <div className="desk-work org-stack">
      <Timeline event={event} ended={ended} state={timeline} setup={setup.data} hideNow />
      <ActivityManager
        eventId={event.id}
        event={event}
        schedule={timeline.data}
        issues={setup.data?.issues}
        onChange={setup.refresh}
        revision={activity + settings + enrollment}
        enrollment={enrollment}
        onSummary={live.summary}
      />
      {!ended && setup.data && (
        <Entries event={event} onChange={onChange} activities={setup.data.activities} />
      )}
    </div>
  );
}

export function ControlDesk(state: Workspace) {
  const { event, ended, live } = state;
  const { assistant, event: settings } = live.versions;
  const [permissions, refresh] = useState(0);
  const configuration = JSON.stringify(live.boards.map((item) => [item.id, item.version]));
  useEffect(() => refresh((n) => n + 1), [configuration]);
  return (
    <div className="desk-grid">
      <Now {...state} />
      <Workbench {...state} />
      {!ended && (
        <div className="desk-assistant">
          <AssistantPanel eventId={event.id} revision={assistant + settings + permissions} />
        </div>
      )}
    </div>
  );
}
