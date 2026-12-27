import type { ActivityKind, ActivityView, ScheduleItem } from "@jiaoji/schema";
import type { Checkin, Contest, Lottery, Schedule, Tasks } from "../activity-types";
import { boundaries, type EventClock } from "./clock";

export const labels: Record<ActivityKind, string> = {
  schedule: "日程",
  checkin: "签到",
  team: "组队",
  board: "项目看板",
  contest: "比赛",
  tasks: "打卡任务",
  lottery: "抽奖",
};

export function statusOf(item: ActivityView, clock: EventClock) {
  const { opening, closing } = boundaries(item);
  if (!item.open) return "已关闭";
  if (item.kind === "contest" && item.data.published_at) return "名次已公布";
  if (clock.draft) return "发布后生效";
  if (opening && !(Date.parse(opening) <= clock.now)) return "未到开放时间";
  if (closing && clock.now >= Date.parse(closing)) return "已截止";
  if (clock.ended) return item.kind === "contest" ? "仅评委可打分" : "活动已结束";
  return "已开放";
}

export function signedCount(item: Checkin) {
  return item.data.present?.filter((entry) => !entry.historical).length ?? 0;
}

export function brief(item: ActivityView) {
  switch (item.kind) {
    case "schedule":
      return `${item.config.items.length} 个环节`;
    case "checkin": {
      const count = `${signedCount(item)} / ${item.data.expected ?? 0} 人`;
      return [item.data.session_label, count].filter(Boolean).join(" · ");
    }
    case "team":
      return `${item.data.teams.length} 支队伍`;
    case "board":
      return `${item.data.entries.length} 件作品`;
    case "contest":
      return `${item.config.judges.length} 位评委`;
    case "tasks":
      return `${item.config.tasks.length} 项任务`;
    case "lottery":
      return `${item.data.winners.length} 人中奖`;
  }
}

export function sessionPatch(activity: Checkin, value: string) {
  const [schedule, item] = value.split(":");
  return {
    config: { ...activity.config, item_id: item ?? null },
    links: schedule ? { sessions: schedule } : {},
  };
}

export function checkinPlan(gates: Checkin[], schedule: Schedule, session: ScheduleItem) {
  const linked = gates.filter((gate) => gate.links.sessions === schedule.id);
  const existing = linked.find((gate) => gate.config.item_id === session.id);
  if (existing) return { kind: "existing", activity: existing } as const;
  const reuse = linked.find(
    (gate) => gate.open && !gate.config.item_id && !gate.data.present?.length,
  );
  if (reuse) return { kind: "reuse", activity: reuse } as const;
  return { kind: "new" } as const;
}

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

type Prize = Lottery["config"]["prizes"][number];

export function prizeSlots(activity: Lottery, prize: Prize) {
  return (
    prize.count - activity.data.winners.filter((winner) => winner.prize_id === prize.id).length
  );
}

export function drawReason(activity: Lottery, prize: Prize, clock: EventClock, changed: boolean) {
  if (changed) return "请先保存奖项";
  if (prizeSlots(activity, prize) <= 0) return "已抽完";
  const status = statusOf(activity, clock);
  if (status !== "已开放") return status;
  if (!activity.data.remaining) return activity.data.empty_reason || "暂无符合条件的成员";
  return "";
}

export function deskAccess(activity: Checkin | Tasks, clock: EventClock, manager: boolean) {
  if (clock.draft || (!manager && statusOf(activity, clock) !== "已开放")) return "blocked";
  const opening = activity.config.opens_at;
  if (opening && !(Date.parse(opening) <= clock.now)) {
    const records = activity.kind === "tasks" ? activity.data.progress : activity.data.present;
    return manager && records?.length ? "corrections" : "blocked";
  }
  return "open";
}
