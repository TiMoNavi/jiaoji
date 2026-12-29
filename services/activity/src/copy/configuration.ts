import { randomUUID } from "node:crypto";
import { type ActivityKind, ContestConfig, TasksConfig, TeamConfig } from "@jiaoji/schema";
import { previous, copyLabel } from "./labels";
import { moduleOf } from "../service/states";
export { copyLabel } from "./labels";
function copyTracks(tracks: string[]) {
  const labels = tracks.map((track, index) => copyLabel(track, "赛道 " + (index + 1)));
  // 替换后不能和主办方原有的“赛道 1”等同名。
  if (new Set(labels).size !== labels.length)
    return tracks.map((_, index) => "赛道 " + (index + 1));
  return labels;
}

function contestSettings(value: unknown): ContestConfig {
  const config = previous(ContestConfig, value);
  return {
    tracks: copyTracks(config.tracks),
    criteria: config.criteria.map(({ name, max }, index) => ({
      id: randomUUID(),
      name: copyLabel(name, "评分项 " + (index + 1)),
      max,
    })),
    audience_votes: config.audience_votes,
    judges: [],
    closes_at: null,
  };
}

function taskSettings(value: unknown): TasksConfig {
  return {
    tasks: previous(TasksConfig, value).tasks.map(({ title, verify }, index) => ({
      id: randomUUID(),
      title: copyLabel(title, "任务 " + (index + 1)),
      verify,
      description: "",
    })),
    closes_at: null,
  };
}

export function copySettings(kind: ActivityKind, value: unknown) {
  const item = moduleOf(kind);
  if (item.copySettings) return item.copySettings(value);
  switch (kind) {
    case "schedule":
      // 每个环节必须有开始时间。新场日期未定，保留日程板块，等创建者重新安排环节。
      return { items: [] };
    case "checkin":
      return { item_id: null };
    case "team":
      return { max_size: previous(TeamConfig, value).max_size, closes_at: null };
    case "board":
      return { closes_at: null };
    case "contest":
      return contestSettings(value);
    case "tasks":
      return taskSettings(value);
    default:
      return item.defaultConfig();
  }
}
