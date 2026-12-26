/**
 * 比赛：给一批项目分赛道、评委打分、观众投票，由主办方点公布。
 * 评委只看得到自己打的分；公布前成员看不到任何汇总。公布时把名次固定下来。
 */
import {
  ContestConfig,
  Uuid,
  type ContestData,
  type ContestResult,
  type EventRole,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ActivityModule, EntryResource, ModuleContext } from "./framework";
import { assertBefore } from "./text";

/** 公布时固定下来的一行；名字在看的时候再查 */
type Placed = Omit<ContestResult, "by"> & {
  team_name: string | null;
  owner: string;
};

export interface ContestState {
  /** 仅服务端保存，旧版比赛没有这两个字段。 */
  judgeAdmissions?: Record<string, string>;
  criteriaLocked?: boolean;
  /** 评委 → 项目 → 评分项 → 分数 */
  scores: Record<string, Record<string, Record<string, number>>>;
  votes: Record<string, string[]>;
  tracks: Record<string, string>;
  published: { at: string; results: Placed[] } | null;
}

type Context = ModuleContext<ContestConfig, ContestState>;

const trackOf = (config: ContestConfig, state: ContestState, entryId: string) => {
  const track = state.tracks[entryId] ?? "";
  return config.tracks.includes(track) ? track : "";
};

/** 只算还在场的评委和投票人：退出或被移出的人，打过的分和投过的票先不计 */
function counted(
  config: ContestConfig,
  state: ContestState,
  present: ReadonlyMap<string, unknown>,
) {
  return {
    judges: config.judges.filter((id) => present.has(id)),
    votes: Object.entries(state.votes).flatMap(([id, list]) => (present.has(id) ? [list] : [])),
  };
}

function rankResults(rows: Placed[]) {
  rows.sort(
    (a, b) =>
      a.track.localeCompare(b.track, "zh-CN") ||
      (b.score ?? -1) - (a.score ?? -1) ||
      b.votes - a.votes,
  );
  for (const row of rows) {
    if (row.score === null) continue;
    row.rank =
      rows.filter((other) => other.track === row.track && (other.score ?? -1) > row.score!).length +
      1;
  }
  return rows;
}
function tally(
  config: ContestConfig,
  state: ContestState,
  entries: EntryResource[],
  present: ReadonlyMap<string, unknown>,
): Placed[] {
  const { judges, votes } = counted(config, state, present);
  const rows = entries.map((entry) => {
    const totals = judges.flatMap((judge) => {
      const given = state.scores[judge]?.[entry.id];
      if (!given) return [];
      return [config.criteria.reduce((sum, item) => sum + (given[item.id] ?? 0), 0)];
    });
    const average = totals.length
      ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100
      : null;
    return {
      entry_id: entry.id,
      title: entry.title,
      team_name: entry.team_name,
      owner: entry.owner,
      track: trackOf(config, state, entry.id),
      score: average,
      judged_by: totals.length,
      votes: votes.filter((list) => list.includes(entry.id)).length,
      rank: null as number | null,
    };
  });
  return rankResults(rows);
}

function entryOf({ upstream }: Context, id: string) {
  const entry = upstream.entries?.find((item) => item.id === id);
  if (!entry) throw new AppError("not_found", "这个项目已经撤回了");
  return entry;
}

function assertOpen({ state, config, now }: Context) {
  if (state.published) throw new AppError("conflict", "名次已经公布了");
  assertBefore(config.closes_at, now, "评审");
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
  checkChange(state, before, after) {
    const scored = Object.values(state.scores).some((given) => Object.keys(given).length);
    if ((scored || state.criteriaLocked) && !sameCriteria(before.criteria, after.criteria)) {
      throw new AppError("conflict", "已经有评委打分了，不能再改评分项");
    }
  },
  linksLocked: (state) =>
    Boolean(state.criteriaLocked) ||
    Object.keys(state.scores).length > 0 ||
    Object.keys(state.votes).length > 0,
  actions: {
    score: {
      input: score,
      roles: everyone,
      afterEnd: true,
      apply(context, input: z.infer<typeof score>) {
        const { state, config, actor } = context;
        if (!config.judges.includes(actor.userId)) {
          throw new AppError("forbidden", "只有评委能打分");
        }
        assertOpen(context);
        if (entryOf(context, input.entry_id).members.includes(actor.userId)) {
          throw new AppError("forbidden", "不能给自己参与的项目打分");
        }
        const complete =
          Object.keys(input.scores).length === config.criteria.length &&
          config.criteria.every((item) => (input.scores[item.id] ?? Infinity) <= item.max);
        if (!complete) throw new AppError("validation_failed", "每一项都要打分，且不能超过满分");
        const mine = { ...state.scores[actor.userId], [input.entry_id]: input.scores };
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
      apply(context, { entry_id, on }: z.infer<typeof vote>) {
        const { state, config, actor, upstream } = context;
        assertOpen(context);
        const entry = entryOf(context, entry_id);
        // 撤回了的项目占着的票还给本人
        const mine = (state.votes[actor.userId] ?? []).filter((id) =>
          upstream.entries?.some((item) => item.id === id),
        );
        if (mine.includes(entry_id) === on) return state;
        if (on) {
          if (entry.members.includes(actor.userId)) {
            throw new AppError("forbidden", "不能给自己参与的项目投票");
          }
          if (mine.length >= config.audience_votes) {
            throw new AppError("conflict", `每人最多投 ${config.audience_votes} 票`);
          }
        }
        const next = on ? [...mine, entry_id] : mine.filter((id) => id !== entry_id);
        return { ...state, votes: { ...state.votes, [actor.userId]: next } };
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
      async apply({ state, config, now, upstream, members }) {
        if (state.published) return state;
        if (!upstream.entries?.length) throw new AppError("conflict", "还没有项目可以公布");
        const results = tally(config, state, upstream.entries, await members());
        return { ...state, published: { at: now.toISOString(), results } };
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
  async report({ state, config, upstream, names, members }) {
    const entries = upstream.entries ?? [];
    const present = await members();
    const { judges, votes } = counted(config, state, present);
    const judged = entries.filter((entry) =>
      judges.some((judge) => state.scores[judge]?.[entry.id]),
    );
    const results = state.published?.results ?? tally(config, state, entries, present);
    const cards = await names(results.map((row) => row.owner));
    return {
      metrics: [
        { label: "已有评分的项目", value: `${judged.length} / ${entries.length}` },
        { label: "投票人数", value: String(votes.length) },
        { label: "名次", value: state.published ? "已公布" : "未公布" },
      ],
      table: {
        columns: ["赛道", "名次", "项目", "队伍或个人", "平均分", "评委数", "票数"],
        rows: results.map((row) => [
          row.track,
          row.rank === null ? "" : String(row.rank),
          row.title,
          row.team_name ?? cards.get(row.owner) ?? "已注销",
          row.score === null ? "" : String(row.score),
          String(row.judged_by),
          String(row.votes),
        ]),
      },
    };
  },
  async view({ state, config, actor, upstream, names, members }): Promise<ContestData> {
    const entries = upstream.entries ?? [];
    const placed =
      state.published?.results ??
      (actor.role === "organizer" ? tally(config, state, entries, await members()) : null);
    const cards = await names([
      ...new Set([...entries, ...(placed ?? [])].map((entry) => entry.owner).filter(Boolean)),
    ]);
    const by = (item: { team_name: string | null; owner: string }) =>
      item.team_name ?? cards.get(item.owner) ?? "已注销";
    const judge = config.judges.includes(actor.userId);
    const known = new Set(entries.map((entry) => entry.id));
    return {
      entries: entries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        by: by(entry),
        track: trackOf(config, state, entry.id),
        mine: entry.members.includes(actor.userId),
      })),
      is_judge: judge,
      my_scores: judge ? (state.scores[actor.userId] ?? {}) : {},
      my_votes: (state.votes[actor.userId] ?? []).filter((id) => known.has(id)),
      published_at: state.published?.at ?? null,
      results:
        placed?.map(({ team_name, owner, ...row }) => ({
          ...row,
          by: by({ team_name, owner }),
        })) ?? null,
    };
  },
  forget(state, userId) {
    const { [userId]: _admission, ...judgeAdmissions } = state.judgeAdmissions ?? {};
    const { [userId]: _scores, ...scores } = state.scores;
    const { [userId]: _votes, ...votes } = state.votes;
    const published = state.published && {
      ...state.published,
      results: state.published.results.map((row) =>
        row.owner === userId ? { ...row, owner: "" } : row,
      ),
    };
    return { ...state, judgeAdmissions, scores, votes, published };
  },
  forgetConfig: (config, userId) => ({
    ...config,
    judges: config.judges.filter((id) => id !== userId),
  }),
};
