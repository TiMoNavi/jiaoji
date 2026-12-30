import {
  contestScoring,
  contestSource,
  type ActivityView,
  type ContestConfig,
} from "@jiaoji/schema";
import type { Board, Contest } from "../../activity-types";
import { stageOf } from "../../activity-state";
import { connectedTo } from "../../resource-links";

export function linkedBoard(activity: Contest, items: ActivityView[]) {
  if (contestSource(activity.config) !== "entries") return;
  const board = connectedTo(items, activity, "entries");
  return board && "by_team" in board.data ? (board as Board) : undefined;
}

export function sourceReady(activity: Contest, items: ActivityView[], now = Date.now()) {
  const source = contestSource(activity.config);
  if (source !== "entries" && source !== "teams") return true;
  const connected = connectedTo(items, activity, source);
  return Boolean(connected && stageOf(connected, false, now) !== "upcoming");
}

export function contestVisible(activity: Contest, items: ActivityView[], now = Date.now()) {
  return (
    activity.open &&
    stageOf(activity, false, now) !== "upcoming" &&
    sourceReady(activity, items, now)
  );
}

export const usesJury = (config: ContestConfig) =>
  ["combined", "jury"].includes(contestScoring(config));
export const usesAudience = (config: ContestConfig) =>
  ["combined", "audience"].includes(contestScoring(config));

type Config = Contest["config"];

export function scoreConfig(
  config: Config,
  names: string,
  criteria: Config["criteria"],
  votes: number,
) {
  const tracks = names
    .split(/[、,，]/)
    .map((value) => value.trim())
    .filter(Boolean);
  if (
    tracks.length > 8 ||
    tracks.some((t) => t.length > 20) ||
    tracks.length !== new Set(tracks).size
  ) {
    throw new Error("最多设置 8 条赛道，每条 20 字以内，名称不能重复");
  }
  if (!Number.isInteger(votes) || votes < 0 || votes > 10) throw new Error("每人可投 0 至 10 票");
  if (contestScoring(config) === "audience" && !votes)
    throw new Error("按票数排名时，每人至少可投 1 票");
  const items = criteria.map((item) => ({ ...item, name: item.name.trim() }));
  if (
    !items.length ||
    items.length > 8 ||
    items.some((item) => !item.name || item.name.length > 20)
  ) {
    throw new Error("请填写 1 至 8 项评分标准，每项名称 20 字以内");
  }
  if (items.some((item) => !Number.isInteger(item.max) || item.max < 1 || item.max > 100)) {
    throw new Error("每项满分请填 1 至 100 的整数");
  }
  return { ...config, tracks, criteria: items, audience_votes: votes };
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
    usesAudience(config) &&
    config.audience_votes > 0;
  return { voted, remaining, visible, enabled: visible && (voted || remaining > 0) };
}
