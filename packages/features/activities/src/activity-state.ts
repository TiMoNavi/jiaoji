import type { ActivityKind, ActivityView, TeamView } from "@jiaoji/schema";
import type { Board, Team, Contest } from "./activity-types";

export type Stage = "upcoming" | "closed" | "ended" | "active" | "past";
export function closed(open: boolean, closesAt: string | null, now = Date.now()) {
  return !open || (closesAt !== null && !(now < Date.parse(closesAt)));
}
export function stageOf(activity: ActivityView, ended: boolean, now = Date.now()): Stage {
  const { open, config } = activity;
  if (!open) return "closed";
  if ("closes_at" in config && closed(true, config.closes_at, now)) return "past";
  if (ended && activity.kind !== "schedule" && activity.kind !== "contest") return "ended";
  if ("opens_at" in config && config.opens_at != null && !(now >= Date.parse(config.opens_at)))
    return "upcoming";
  return "active";
}
export function displayTime(iso: string, zone: string, date = true) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: zone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    ...(date ? ({ month: "numeric", day: "numeric" } as const) : {}),
  }).format(new Date(iso));
}
export function myTeam(activity?: Team) {
  return activity?.data.teams.find((team) => team.id === activity.data.my_team_id);
}
export function linkedBoard(activity: Contest, items: ActivityView[]) {
  return items.find(
    (item): item is Board =>
      item.kind === "board" && item.id === activity.links.entries && item.open,
  );
}
export function linkedTeams(activity: Board, items: ActivityView[]) {
  return items.find(
    (item): item is Team => item.kind === "team" && item.id === activity.links.teams,
  );
}
export function availableActivities(
  items: ActivityView[],
  kind?: ActivityKind,
  requested?: string,
  exitOnly = false,
): ActivityView[] {
  // 本人原链接可以退出撤下的队伍，现场切换器始终只列开放板块。
  const linked =
    kind === "team" && requested ? items.find((item) => item.id === requested) : undefined;
  if (linked?.kind === "team" && (exitOnly || !linked.open)) {
    const hidden = myTeam(linked);
    if (hidden?.hidden)
      return [
        {
          ...linked,
          open: false,
          title: "已撤下的招募",
          data: { ...linked.data, teams: [hidden], applied: [] },
        },
      ];
  }
  if (exitOnly) return [];
  return items.filter((item) => item.open && (!kind || item.kind === kind));
}
export function teammateLink(eventId: string, activity: Team, team: TeamView, ended: boolean) {
  if (
    stageOf(activity, ended) !== "active" ||
    team.id !== activity.data.my_team_id ||
    team.hidden ||
    !team.recruitment_open ||
    team.remaining <= 0 ||
    !team.gaps.length
  )
    return null;
  const query = new URLSearchParams({
    event: eventId,
    via: "team",
    activity: activity.id,
    team: team.id,
  });
  return "/discover?" + query;
}
export function parseGaps(text: string) {
  const gaps = [
    ...new Set(
      text
        .split(/[，,、\n]/u)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
  const error =
    gaps.length > 8
      ? "最多可填 8 个缺口"
      : gaps.some((item) => item.length > 30)
        ? "每个缺口限 30 字"
        : "";
  return { gaps, error };
}
export function validProjectLink(text: string) {
  if (!text.trim()) return true;
  try {
    const url = new URL(text.trim());
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function activityHref(
  code: string,
  item: Pick<ActivityView, "id" | "kind">,
  target?: string,
) {
  const query = new URLSearchParams({ activity: item.id });
  if (target) query.set("target", target);
  return "/e/" + encodeURIComponent(code) + "?" + query + "#" + item.kind;
}

export function scoreValues(
  criteria: Contest["config"]["criteria"],
  typed: Record<string, string>,
) {
  const result: Record<string, number> = {};
  for (const { id, max } of criteria) {
    const value = typed[id]?.trim();
    if (!value || !/^\d+$/u.test(value) || Number(value) > max) return null;
    result[id] = Number(value);
  }
  return result;
}
export function voteState(
  activity: Contest,
  entry: Contest["data"]["entries"][number],
  ended: boolean,
) {
  const { config, data } = activity;
  const voted = data.my_votes.includes(entry.id);
  const remaining = Math.max(0, config.audience_votes - data.my_votes.length);
  const visible =
    !entry.mine &&
    !ended &&
    !data.published_at &&
    stageOf(activity, false) === "active" &&
    config.audience_votes > 0;
  return { voted, remaining, visible, enabled: visible && (voted || remaining > 0) };
}
