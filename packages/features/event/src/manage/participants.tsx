import type { Workspace } from "../manage";
import { Members } from "./members";
import { RosterManager } from "../roster-manage";
import { Detail } from "./ui";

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
        <a className="ap-link" href="#event-report">
          活动已取消，查看或导出名单
        </a>
      ) : (
        <RosterManager event={event} roster={roster} />
      );
    const back = route.returnTab ?? (published ? "people" : undefined);
    return back ? <Detail tab={back}>{manager}</Detail> : manager;
  }
  return (
    <div className="org-stack">
      <Attendees {...state} />
      {event.status !== "cancelled" && (
        <a className="console-secondary" href="#event-roster">
          导入与核对名单{roster.overview?.total ? " · " + roster.overview.total + " 人" : ""}
        </a>
      )}
    </div>
  );
}
