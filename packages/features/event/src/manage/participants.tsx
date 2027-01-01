import { CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import type { OwnedEvent } from "@jiaoji/schema";
import { useEffect, useRef } from "react";
import type { Workspace } from "../manage";
import { Members } from "./members";
import type { Tab } from "./navigation";
import { awaitingApplications } from "./overview-model";
import { RosterManager } from "../roster-manage";
import { Detail } from "./ui";

export function useRosterNavigation(
  route: { tab: Tab; anchor: string },
  status: OwnedEvent["status"],
  refresh: () => unknown,
) {
  const page = route.anchor === "roster" ? "roster" : route.tab;
  const previous = useRef(page);
  useEffect(() => {
    if (previous.current === page) return;
    previous.current = page;
    // 初次进入由 useRoster 读取。切回名单相关页面时补读，不因弹窗、表单或读完名单反复请求。
    if (status !== "cancelled" && (page === "roster" || page === "people" || page === "home"))
      void refresh();
  }, [page, refresh, status]);
}

export function RosterNotice({ event, roster, ended }: Workspace) {
  if (event.status !== "published") return null;
  if (roster.readError)
    return (
      <CloudState compact role="alert">
        {roster.readError}{" "}
        {!roster.readBlocked && (
          <button type="button" className="ap-link" onClick={() => void roster.retry()}>
            重试读取名单
          </button>
        )}
      </CloudState>
    );
  const count = awaitingApplications(event, roster);
  if (!count) return null;
  return (
    <a className="console-alert roster-notice" href="#event-roster">
      <span>
        {count} 份名单申请{ended ? "未核对" : "待核对"}
        {roster.overview?.total ? " · 名单共 " + roster.overview.total + " 人" : ""}
      </span>
      <b>{ended ? "查看名单" : "去核对名单"}</b>
    </a>
  );
}

export function Attendees({ event, load, live, route }: Workspace) {
  const mode =
    route.anchor === "admins"
      ? "admins"
      : route.anchor === "checkin-members"
        ? "checkin"
        : "people";
  const options = { mode, activityRevision: live.versions.activity } as const;
  return (
    <Members
      key={mode}
      event={event}
      onChange={load}
      revision={live.versions.enrollment}
      {...options}
    />
  );
}

export function People(state: Workspace) {
  const { event, roster, route } = state;
  const published = event.status !== "draft";
  const rosterOpen = route.anchor === "roster";
  if (rosterOpen || !published) {
    const manager =
      event.status === "cancelled" ? (
        <CloudState>
          <a className="ap-link" href="#event-report">
            活动已取消，查看或导出名单
          </a>
        </CloudState>
      ) : (
        <RosterManager event={event} roster={roster} ended={state.ended} />
      );
    const back = route.returnTab ?? (published ? "people" : undefined);
    return back ? <Detail tab={back}>{manager}</Detail> : manager;
  }
  return (
    <div className="org-stack">
      <RosterNotice {...state} />
      <Attendees {...state} />
      {event.status !== "cancelled" &&
        !roster.readBlocked &&
        !awaitingApplications(event, roster) && (
          <a className="console-secondary" href="#event-roster">
            <PropIcon name="card" />
            {state.ended ? "查看名单" : "导入与核对名单"}
            {!roster.readError && roster.overview?.total
              ? " · " + roster.overview.total + " 人"
              : ""}
          </a>
        )}
    </div>
  );
}
