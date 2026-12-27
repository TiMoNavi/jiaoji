/**
 * 比赛：给一批项目分赛道、评委打分、观众投票，由主办方点公布。
 * 评委只看得到自己打的分；公布前成员看不到任何汇总。公布时把名次固定下来。
 */
import { ContestConfig, Uuid, type EventRole } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ActivityModule } from "./framework";
import {
  isJudge,
  completeScore,
  currentBallot,
  scored,
  voted,
  tally,
  report,
  view,
  type Context,
  type ContestState,
} from "./contest-results";
export type { ContestState } from "./contest-results";

export function contestTiming(config: ContestConfig, now: Date) {
  if (config.opens_at && Date.parse(config.opens_at) > now.getTime())
    return "比赛尚未开始，请到开放时间再试";
  if (config.closes_at && Date.parse(config.closes_at) <= now.getTime())
    return "评审已经截止了，请等待主办方公布结果";
  return null;
}

function entryOf({ upstream }: Context, id: string) {
  const entry = upstream.entries?.find((item) => item.id === id);
  if (!entry) throw new AppError("not_found", "这个项目已经撤回了");
  return entry;
}

function assertOpen({ state, config, now, open, upstream, closedSources }: Context) {
  if (!open) throw new AppError("conflict", "比赛已经关闭，请联系主办方");
  if (!upstream.entries) throw new AppError("conflict", "比赛还没接入项目看板，请联系主办方");
  if (closedSources?.has("entries"))
    throw new AppError("conflict", "项目看板尚未开放或已关闭，请联系主办方");
  if (state.published) throw new AppError("conflict", "名次已经公布了");
  const problem = contestTiming(config, now);
  if (problem) throw new AppError("conflict", problem);
}

/** PostgreSQL 的 JSONB 会调整对象键顺序，改评委时按评分项内容和次序核对。 */
function sameCriteria(before: ContestConfig["criteria"], after: ContestConfig["criteria"]) {
  return (
    before.length === after.length &&
    before.every((item, index) => {
      const next = after[index];
      return item.id === next?.id && item.name === next.name && item.max === next.max;
    })
  );
}

const score = z.object({ entry_id: Uuid, scores: z.record(Uuid, z.int().min(0).max(100)) });
const vote = z.object({ entry_id: Uuid, on: z.boolean() });
const assign = z.object({ entry_id: Uuid, track: z.string().max(20) });
const nothing = z.object({});
const everyone: EventRole[] = ["organizer", "member"];

export const contest: ActivityModule<ContestConfig, ContestState> = {
  kind: "contest",
  version: 1,
  title: "比赛",
  provides: ["results"],
  needs: { entries: "entries" },
  config: ContestConfig,
  defaultConfig: () => ({
    tracks: [],
    criteria: [{ id: "00000000-0000-4000-8000-000000000001", name: "总分", max: 10 }],
    judges: [],
    audience_votes: 3,
    closes_at: null,
  }),
  initialState: () => ({ scores: {}, votes: {}, tracks: {}, published: null }),
  validate(config) {
    const unique = (values: string[]) => new Set(values).size === values.length;
    if (
      !unique(config.tracks) ||
      !unique(config.judges) ||
      !unique(config.criteria.map((item) => item.id))
    ) {
      throw new AppError("validation_failed", "赛道、评分项和评委都不能重复");
    }
  },
  checkChange(state, before, after, { admissions }) {
    if (
      after.audience_votes < before.audience_votes &&
      Object.keys(state.votes).some(
        (id) => currentBallot(state, admissions, id).length > after.audience_votes,
      )
    ) {
      throw new AppError("conflict", "已有成员投出的票数超过新上限，请保留原上限或调高票数");
    }
    const hasScores = Object.values(state.scores).some((given) => Object.keys(given).length);
    if ((hasScores || state.criteriaLocked) && !sameCriteria(before.criteria, after.criteria)) {
      throw new AppError("conflict", "已经有评委打分了，不能再改评分项");
    }
  },
  linksLocked: (state) =>
    Boolean(state.published) ||
    Boolean(state.criteriaLocked) ||
    Object.keys(state.scores).length > 0 ||
    Object.keys(state.votes).length > 0,
  actions: {
    score: {
      input: score,
      roles: everyone,
      afterEnd: true,
      whenClosed: "nobody",
      checkAvailability(context, input: z.infer<typeof score>) {
        if (!isJudge(context, context.actor.userId)) {
          throw new AppError("forbidden", "只有评委能打分");
        }
        assertOpen(context);
        if (entryOf(context, input.entry_id).members.includes(context.actor.userId)) {
          throw new AppError("forbidden", "不能给自己参与的项目打分");
        }
      },
      apply(context, input: z.infer<typeof score>) {
        const { state, config, actor } = context;
        if (!completeScore(config.criteria, input.scores)) {
          throw new AppError("validation_failed", "每一项都要打分，且不能超过满分");
        }
        const mine = { ...scored(context, actor.userId), [input.entry_id]: input.scores };
        return {
          ...state,
          criteriaLocked: true,
          scores: { ...state.scores, [actor.userId]: mine },
        };
      },
    },
    vote: {
      input: vote,
      roles: everyone,
      afterEnd: false,
      whenClosed: "nobody",
      checkAvailability(context, { entry_id, on }: z.infer<typeof vote>) {
        assertOpen(context);
        const entry = entryOf(context, entry_id);
        if (on && entry.members.includes(context.actor.userId)) {
          throw new AppError("forbidden", "不能给自己参与的项目投票");
        }
      },
      apply(context, { entry_id, on }: z.infer<typeof vote>) {
        const { state, config, actor, admissions } = context;
        const admission = admissions.get(actor.userId);
        if (!admission) throw new AppError("forbidden", "无法确认本次入场资格，请刷新后再试");
        const mine = voted(context, actor.userId);
        if (mine.includes(entry_id) === on) return state;
        if (on && mine.length >= config.audience_votes) {
          throw new AppError("conflict", `每人最多投 ${config.audience_votes} 票`);
        }
        const next = on ? [...mine, entry_id] : mine.filter((id) => id !== entry_id);
        return {
          ...state,
          voterAdmissions: { ...state.voterAdmissions, [actor.userId]: admission },
          votes: { ...state.votes, [actor.userId]: next },
        };
      },
    },
    assign: {
      input: assign,
      roles: ["organizer"],
      apply(context, { entry_id, track }: z.infer<typeof assign>) {
        const { state, config } = context;
        if (state.published) throw new AppError("conflict", "名次已经公布了");
        entryOf(context, entry_id);
        if (track && !config.tracks.includes(track)) {
          throw new AppError("not_found", "没有这个赛道");
        }
        return { ...state, tracks: { ...state.tracks, [entry_id]: track } };
      },
    },
    publish: {
      input: nothing,
      roles: ["organizer"],
      apply(context) {
        const { state, now, upstream } = context;
        if (state.published) return state;
        if (!upstream.entries?.length) throw new AppError("conflict", "还没有项目可以公布");
        return { ...state, published: { at: now.toISOString(), ...tally(context) } };
      },
    },
    unpublish: {
      input: nothing,
      roles: ["organizer"],
      apply({ state }) {
        return state.published ? { ...state, published: null } : state;
      },
    },
  },
  report,
  view,
  forget(state, userId) {
    const { [userId]: _admission, ...judgeAdmissions } = state.judgeAdmissions ?? {};
    const { [userId]: _voter, ...voterAdmissions } = state.voterAdmissions ?? {};
    const { [userId]: _scores, ...scores } = state.scores;
    const { [userId]: _votes, ...votes } = state.votes;
    const published = state.published && {
      ...state.published,
      results: state.published.results.map((row) =>
        row.owner === userId ? { ...row, owner: "" } : row,
      ),
    };
    return { ...state, judgeAdmissions, voterAdmissions, scores, votes, published };
  },
  forgetConfig: (config, userId) => ({
    ...config,
    judges: config.judges.filter((id) => id !== userId),
  }),
};
