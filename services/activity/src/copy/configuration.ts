import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  type ActivityKind,
  ContestConfig,
  InviteCode,
  LotteryConfig,
  TasksConfig,
  TeamConfig,
} from "@jiaoji/schema";
import { AppError, redactMaterial } from "@jiaoji/server";

function previous<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError("validation_failed", "原活动的板块设置有误，请在原活动中修正后再复制");
  }
  return result.data;
}

// 只沿用简短标签。说明、地址、讲者、链接和自由填写的内容不属于可复制的规则。
const shortLabel = /^[\p{L}\p{N} ·（）()、+&-]+$/u;
const privateHint =
  /口令|密码|邀请码|核验码|签到码|讲者|会场|地址|微信|电话|邮箱|password|invite|token|\d{5,}|\d{4}[-年]\d{1,2}/iu;

export function copyLabel(label: string, fallback: string) {
  const text = label.trim().normalize("NFKC");
  if (!shortLabel.test(text) || privateHint.test(text) || redactMaterial(text) !== text) {
    return fallback;
  }
  const tokens = text.match(/[a-z0-9]+/gi) ?? [];
  const containsCode = tokens.some((token) => {
    const candidate = /\d/.test(token) ? token.toUpperCase() : token;
    return InviteCode.safeParse(candidate).success;
  });
  return containsCode ? fallback : label.trim();
}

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

function lotterySettings(value: unknown): LotteryConfig {
  const config = previous(LotteryConfig, value);
  return {
    prizes: config.prizes.map(({ name, count }, index) => ({
      id: randomUUID(),
      name: copyLabel(name, "奖项 " + (index + 1)),
      count,
    })),
    min_tasks: config.min_tasks,
  };
}

export function copySettings(kind: ActivityKind, value: unknown) {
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
    case "lottery":
      return lotterySettings(value);
  }
}
