import { NotificationTarget, type ActivityKind, type ActivityView } from "@jiaoji/schema";
import { stageOf } from "./activity-state";

type Link = {
  activity?: string;
  target?: string;
  source?: string;
  notice?: NotificationTarget | null;
};

function single(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? values[0]?.toLowerCase() : undefined;
}

function readNotice(params: URLSearchParams, eventId: string, panel: ActivityKind) {
  const kind = single(params, "notice");
  const schedule = kind === "schedule";
  if (schedule ? panel !== "schedule" : panel !== "team") return null;
  if (!schedule && kind !== "team_request" && kind !== "team_result") return null;
  if (params.has(schedule ? "target" : "activity")) return null;
  const parsed = NotificationTarget.safeParse({
    kind,
    event_id: single(params, "notice_event"),
    target_id: single(params, schedule ? "activity" : "target"),
    version: Number(single(params, "notice_version")),
  });
  return parsed.success && parsed.data.event_id === eventId.toLowerCase() ? parsed.data : null;
}

export function activityLink(
  eventId: string,
  kind: ActivityKind | undefined,
  location?: Pick<Location, "hash" | "search" | "href">,
): Link {
  if (!location || !kind || location.hash !== "#" + kind) return {};
  const params = new URLSearchParams(location.search);
  if (params.has("notice") || params.has("notice_event") || params.has("notice_version"))
    return { source: location.href, notice: readNotice(params, eventId, kind) };
  return { activity: single(params, "activity"), target: single(params, "target") };
}

function matches(activity: ActivityView, notice: NotificationTarget, ended: boolean) {
  if (!activity.open) return false;
  const { target_id: id, version } = notice;
  if (notice.kind === "schedule")
    return (
      activity.kind === "schedule" &&
      activity.id === id &&
      activity.version >= version &&
      activity.config.items.some((item) => activity.data.favorites.includes(item.id))
    );
  if (activity.kind !== "team") return false;
  const { teams, my_team_id } = activity.data;
  if (notice.kind === "team_request" && version === 1 && stageOf(activity, ended) === "active")
    return teams.some(
      (team) =>
        !team.hidden &&
        team.id === my_team_id &&
        team.applicants?.some((applicant) => applicant.application_id === id),
    );
  if (notice.kind !== "team_result" || version !== 2) return false;
  return teams.some(
    (team) =>
      !team.hidden &&
      team.my_application?.id === id &&
      (team.my_application.status === "accepted" || team.my_application.status === "rejected"),
  );
}

/** 只用本次读取中仍可见的目标。通知失效时不能代选另一个板块或另一条申请。 */
export function selectionFor(
  options: ActivityView[],
  picked: string | undefined,
  ended: boolean,
  notice?: NotificationTarget | null,
) {
  if (notice === undefined) return options.find((item) => item.id === picked) ?? options[0];
  if (!notice) return;
  const matching = options.filter((item) => matches(item, notice, ended));
  return matching.length === 1 ? matching[0] : undefined;
}
