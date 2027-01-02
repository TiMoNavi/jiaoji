/** 参赛名单随来源变化，只有正式公布的排名使用快照。 */
import {
  blockDefinition,
  ContestConfig,
  contestSource,
  contestScoring,
  Uuid,
  type EventRole,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ActivityModule } from "../../framework";
import {
  isJudge,
  completeScore,
  scored,
  voted,
  acceptsVotes,
  tally,
  report,
  view,
  type ContestState,
} from "./results";
import { entryOf, assertOpen } from "./rules";
import { bindState, currentAppointments } from "./appointments";
import { validate, setupIssues, copySettings, checkChange, linksLocked } from "./configuration";
import { prepareResources } from "./entrants";
import { detach, forget, redact } from "./history";
import { record } from "./record";

const score = z.object({ entry_id: Uuid, scores: z.record(Uuid, z.int().min(0).max(100)) });
const vote = z.object({ entry_id: Uuid, on: z.boolean() });
const assign = z.object({ entry_id: Uuid, track: z.string().max(20) });
const nothing = z.object({});
const everyone: EventRole[] = ["organizer", "member"];
const requiresMemberList = (config: ContestConfig) => contestSource(config) === "members";

const details = blockDefinition("contest");
const contest: ActivityModule<ContestConfig, ContestState> = {
  kind: "contest",
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  config: ContestConfig,
  defaultConfig: () => ({
    tracks: [],
    criteria: [{ id: "00000000-0000-4000-8000-000000000001", name: "总分", max: 10 }],
    judges: [],
    audience_votes: 3,
    closes_at: null,
  }),
  initialState: () => ({ scores: {}, votes: {}, tracks: {}, published: null }),
  validate,
  setupIssues,
  setupMembership: { assignments: "judgeAdmissions", snapshot: "published" },
  copySettings,
  checkChange,
  linksLocked,
  bindState,
  currentRow: currentAppointments,
  prepareResources,
  detach,
  redact,
  actions: {
    record,
    score: {
      input: score,
      requiresMemberList,
      roles: everyone,
      afterEnd: true,
      whenClosed: "nobody",
      checkAvailability(context, input: z.infer<typeof score>) {
        if (!isJudge(context, context.actor.userId)) {
          throw new AppError("forbidden", "只有评委能打分");
        }
        assertOpen(context);
        if (entryOf(context, input.entry_id).members.includes(context.actor.userId)) {
          throw new AppError("forbidden", "不能给自己参与的对象打分");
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
      requiresMemberList,
      roles: everyone,
      afterEnd: false,
      whenClosed: "nobody",
      checkAvailability(context, { entry_id, on }: z.infer<typeof vote>) {
        assertOpen(context);
        if (!acceptsVotes(context.config)) throw new AppError("conflict", "这场比赛未开放观众投票");
        const entry = entryOf(context, entry_id);
        if (on && entry.members.includes(context.actor.userId)) {
          throw new AppError("forbidden", "不能给自己参与的对象投票");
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
        if (!upstream.entries?.length) throw new AppError("conflict", "还没有参赛对象可以公布");
        if (
          contestScoring(context.config) === "manual" &&
          !upstream.entries.some((item) => state.manual?.[item.id])
        )
          throw new AppError("conflict", "请先录入比分、得分或名次");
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
  forget,
  forgetConfig: (config, userId) => ({
    ...config,
    judges: config.judges.filter((id) => id !== userId),
  }),
};

export default contest;
