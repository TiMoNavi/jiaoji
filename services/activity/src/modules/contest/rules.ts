import type { ContestConfig } from "@jiaoji/schema";

export function contestTiming(config: ContestConfig, now: Date) {
  if (config.opens_at && Date.parse(config.opens_at) > now.getTime())
    return "比赛尚未开始，请到开放时间再试";
  if (config.closes_at && Date.parse(config.closes_at) <= now.getTime())
    return "评审已经截止了，请等待主办方公布结果";
  return null;
}
