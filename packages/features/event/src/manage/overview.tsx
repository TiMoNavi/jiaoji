import type { ActivityList } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { blockProp, CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import type { Workspace } from "../manage";
import { useReportDownload } from "../report-panel";
import { Invitation } from "./communication";
import { Announcement, LastAnnouncement, useRecap } from "./announcement";
import { OwnerDialog } from "./actions";
import { AlertLink } from "./alerts";
import { RosterNotice } from "./participants";
import { Draft } from "./draft";
import { entryConfigured, entryVisibilityHint } from "./entries-model";
import { FieldRow } from "./settings";
import { PhaseDialog } from "./timeline-now";
import { SignInChoices } from "./sign-in";
import { activityList, attendance, pendingTasks, progress, setupHints } from "./overview-model";
import { useResource } from "./resources";
import { useReload } from "./live";
import { Group, Sheet } from "./ui";
import { Hero, Priority, type CurrentProps } from "./priority";
import "./overview.css";

function Closing({ event }: Workspace) {
  const [denied, deny] = useState("");
  const files = useReportDownload(event.id, deny, !denied);
  const download = () =>
    void files.download("报名名单", (event.info.title || "活动") + "-报名名单.csv");
  return (
    <div>
      <Group title="收尾">
        <button
          type="button"
          className="console-task"
          onClick={download}
          disabled={!!denied || files.busy || files.expired}
        >
          <PropIcon name="form" />
          <span>
            <b>导出名单</b>
            <small>下载报名名单 CSV</small>
          </span>
          <i>{files.busy ? "准备中…" : "导出"}</i>
        </button>
        <a className="console-task" href="#event-report">
          <PropIcon name="chat" />
          <span>
            <b>参加者反馈</b>
            <small>查看反馈汇总和本场数据</small>
          </span>
          <i>查看</i>
        </a>
      </Group>
      {(denied || files.error) && (
        <p className="ev-error" role="alert">
          {denied || files.error}
        </p>
      )}
      {files.message && <p role="status">{files.message}</p>}
    </div>
  );
}

export function Preparation({
  setup,
  stage,
}: {
  setup: Pick<Workspace["setup"], "data">;
  stage: Workspace["stage"];
}) {
  if (!setup.data) return null;
  const tasks = pendingTasks(setup.data);
  if (!tasks.length) return null;
  const live = stage === "进行中";
  return (
    <Group title={live ? "现场还可以补充" : "开始前可以准备"} hint={live ? "可选" : "不做也能办"}>
      {tasks.map((item) => (
        <a className="console-task" key={item.id} href={item.href}>
          <PropIcon name={blockProp(item.kind)} />
          <span>
            <b>{item.caption}</b>
            <small>{item.message}</small>
          </span>
          <i>去填</i>
        </a>
      ))}
    </Group>
  );
}

function SetupRetry({ error, load }: Workspace["setup"]) {
  return (
    <CloudState compact className="ev-error" role="alert">
      {error}{" "}
      <button className="ap-link" onClick={load}>
        重新核对板块
      </button>
    </CloudState>
  );
}

function SetupLinks({
  links,
  ended,
  uncertain,
}: {
  links: ReturnType<typeof activityList>;
  ended: boolean;
  uncertain: boolean;
}) {
  const inactive = uncertain ? "未开放或待核对" : "未开放";
  return (
    <>
      {[true, false].map((active) => {
        const group = links.filter((item) => active === item.active);
        return group.length ? (
          <div className="org-availability" key={String(active)}>
            <strong>{active ? "已开放" : inactive}</strong>
            <div className="org-row">
              {group.map((item) => (
                <a
                  key={item.label}
                  data-open={active}
                  href={ended && item.link === "#event-entries" ? undefined : item.link}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        ) : null;
      })}
    </>
  );
}

function SetupSummary({ event, setup, ended, route }: Workspace) {
  const { data, error, load, loading } = setup;
  const ready = !!data;
  useEffect(() => {
    if (ready && route.anchor === "setup")
      document.getElementById("event-setup")?.scrollIntoView({ block: "nearest" });
  }, [route.anchor, ready]);
  if (error) return <SetupRetry {...setup} />;
  if (!data || data.state === "pending") return null;
  const links = activityList(data, event);
  const uncertain = data.activities.some(
    (item) => item.open && item.configured === undefined && !entryConfigured(item, data.issues),
  );
  return (
    <details
      className="console-summary"
      id="event-setup"
      open={route.anchor === "setup" || undefined}
    >
      <summary>查看参加者的活动入口</summary>
      <div className="org-stack">
        {!ended && <p>{setupHints[data.template_id]}</p>}
        <p>{entryVisibilityHint}</p>
        <SetupLinks links={links} ended={ended} uncertain={uncertain} />
        <button type="button" className="ap-link" disabled={loading} onClick={load}>
          {loading ? "正在核对…" : "刷新设置"}
        </button>
      </div>
    </details>
  );
}

function HomeModal({
  state,
  visits,
  proposal,
  error,
  retry,
}: CurrentProps & { error?: string; retry: () => void }) {
  const { event, route, ended, timeline } = state;
  if (route.anchor === "invite") return <Invitation {...state} />;
  if (route.anchor === "announcement" || (route.anchor === "recap" && ended))
    return <Announcement key={route.anchor} {...state} proposal={proposal} />;
  if (!ended && route.anchor === "code")
    return <SignInChoices state={state} visits={visits} error={error} retry={retry} />;
  if (!ended && route.anchor === "reschedule")
    return (
      <Sheet title="改时间地点" close={() => route.close()}>
        <div className="console-rows">
          <FieldRow event={event} name="time" />
          <FieldRow event={event} name="location" />
        </div>
      </Sheet>
    );
  if (route.anchor === "next" && state.stage === "进行中") {
    const target = progress(timeline.data).next;
    if (target) return <PhaseDialog state={state} target={target.id} close={() => route.close()} />;
  }
  return <OwnerDialog key={route.anchor} {...state} />;
}

function useVisits(data: ActivityList | undefined, setup: Workspace["setup"]["data"]) {
  const [tick, set] = useState(Date.now);
  const now = Math.max(tick, Date.now());
  const visits = attendance(data, setup, now);
  const next = visits?.nextAt;
  useEffect(() => {
    if (!next) return;
    const wait = Math.min(2_147_000_000, Math.max(0, next - Date.now() + 100));
    const timer = window.setTimeout(() => set(Date.now()), wait);
    return () => window.clearTimeout(timer);
  }, [tick, next]);
  return visits;
}

function Published(state: Workspace) {
  const { event, stage, live, ReportsManager } = state;
  const { activity, enrollment, event: settings } = live.versions;
  const { data, refresh, error } = useResource<ActivityList>("/events/" + event.id + "/activities");
  useReload(activity + enrollment + settings, refresh);
  const visits = useVisits(data, state.setup.data);
  const proposal = useRecap(event);
  const props = { state, visits, proposal };
  return (
    <>
      <Priority {...props} />
      {error && (
        <CloudState compact role="alert">
          签到数据暂不可用。{error}{" "}
          <button className="ap-link" onClick={refresh}>
            重试
          </button>
        </CloudState>
      )}
      {(stage !== "未开始" || state.roster.readError) && <RosterNotice {...state} />}
      {ReportsManager && <AlertLink {...state} />}
      {stage === "已结束" ? <Closing {...state} /> : <Preparation {...state} />}
      <LastAnnouncement {...state} />
      <SetupSummary {...state} />
      <HomeModal {...props} retry={refresh} error={error} />
    </>
  );
}

export function OrganizerOverview(state: Workspace) {
  return (
    <div className="console-home" id="event-overview">
      {state.stage === "已取消" ? (
        <Hero state={state} />
      ) : state.stage === "草稿" ? (
        <>
          <Draft {...state} />
          {!state.pending && <Preparation {...state} />}
          <SetupSummary {...state} />
          {state.route.anchor === "invite" && <Invitation {...state} />}
        </>
      ) : (
        <Published {...state} />
      )}
    </div>
  );
}
