import { contestSource, type ContestConfig } from "@jiaoji/schema";

import { AppError } from "@jiaoji/server";
import type { Context } from "./results";

export function contestTiming(config: ContestConfig, now: Date) {
  if (config.opens_at && Date.parse(config.opens_at) > now.getTime())
    return "比赛尚未开始，请到开放时间再试";
  if (config.closes_at && Date.parse(config.closes_at) <= now.getTime())
    return "评审已经截止了，请等待主办方公布结果";
  return null;
}

export function entryOf({ upstream }: Context, id: string) {
  const entry = upstream.entries?.find((item) => item.id === id);
  if (!entry) throw new AppError("not_found", "参赛名单已变化，请刷新后再试");
  return entry;
}

export function assertOpen({ state, config, now, open, upstream, closedSources }: Context) {
  if (!open) throw new AppError("conflict", "比赛已经关闭，请联系主办方");
  if (!upstream.entries) throw new AppError("conflict", "比赛还没接入参赛名单，请联系主办方");
  if (closedSources?.has(contestSource(config)))
    throw new AppError("conflict", "参赛来源尚未开放或已关闭，请联系主办方");
  if (state.published) throw new AppError("conflict", "名次已经公布了");
  const problem = contestTiming(config, now);
  if (problem) throw new AppError("conflict", problem);
}
