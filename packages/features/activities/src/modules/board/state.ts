import type { ActivityView, EntryView } from "@jiaoji/schema";
import type { Board, Team } from "../../activity-types";
import { sourcesFor } from "../../resource-links";
export function linkedTeams(activity: Board, items: ActivityView[]) {
  return sourcesFor(items, "teams").find(
    (item): item is Team => item.id === activity.links.teams && "teams" in item.data,
  );
}

export function submissionTargets(activity: Board, items: ActivityView[]) {
  const { entries, by_team, allow_solo } = activity.data;
  const teams = linkedTeams(activity, items);
  const team = teams?.data.teams.find((item) => item.id === teams.data.my_team_id && !item.hidden);
  const mixed = by_team && !!allow_solo;
  const mine = entries.find((entry) => entry.mine && entry.team_id === (team?.id ?? null));
  const personal =
    mixed && team ? entries.find((entry) => entry.mine && !entry.team_id) : undefined;
  return { teams, team, mixed, mine, personal, missing: by_team && !team && !mixed };
}

export function entrySelection(activity: Board, teamId?: string, entry?: EntryView) {
  return {
    version: activity.version,
    teamId: teamId ?? null,
    id: entry?.id,
    updated: entry?.updated_at,
  };
}

export type Selection = ReturnType<typeof entrySelection>;

export function selectionChanged(opened: Selection, current: Selection) {
  return (
    opened.version !== current.version ||
    opened.teamId !== current.teamId ||
    opened.id !== current.id ||
    opened.updated !== current.updated
  );
}

export function withdrawal(teamId: string | undefined, userId: string, entry: EntryView) {
  return {
    entry_id: entry.id,
    expected_user_id: userId,
    expected_team_id: teamId ?? null,
    expected_updated_at: entry.updated_at,
  };
}

export function boardMode(activity: Board) {
  const id = activity.links.teams;
  if (!id) return "";
  return (activity.config.allow_solo ? "either:" : "team:") + id;
}

export function changeBoardMode(activity: Board, value: string) {
  const [mode, id] = value.split(":");
  return {
    links: id ? { teams: id } : {},
    config: { ...activity.config, allow_solo: mode === "either" },
  };
}
