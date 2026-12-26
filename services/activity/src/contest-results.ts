import type { ContestConfig, ContestResult, ContestData } from "@jiaoji/schema";
import type { EntryResource, ModuleContext } from "./framework";

/** 公布时固定下来的一行；名字在看的时候再查 */
type Placed = Omit<ContestResult, "by"> & {
  /** 仅供撤下队伍时清理公布快照，不能随结果返回。 */
  team_id?: string | null;
  team_name: string | null;
  owner: string;
};

export interface ContestState {
  /** 入场标识仅服务端持有，缺少凭据的旧记录不能在新一轮入场时重新计入。 */
  judgeAdmissions?: Record<string, string>;
  voterAdmissions?: Record<string, string>;
  criteriaLocked?: boolean;
  /** 评委 → 项目 → 评分项 → 分数 */
  scores: Record<string, Record<string, Record<string, number>>>;
  votes: Record<string, string[]>;
  tracks: Record<string, string>;
  published: { at: string; results: Placed[]; voterCount?: number } | null;
}

export type Context = ModuleContext<ContestConfig, ContestState>;

const trackOf = (config: ContestConfig, state: ContestState, entryId: string) => {
  const track = state.tracks[entryId] ?? "";
  return config.tracks.includes(track) ? track : "";
};

export function isJudge({ config, state, admissions }: Context, id: string) {
  const admission = admissions.get(id);
  return Boolean(
    admission && config.judges.includes(id) && state.judgeAdmissions?.[id] === admission,
  );
}

function candidates(context: Context) {
  return new Map((context.upstream.entries ?? []).map((entry) => [entry.id, entry]));
}

export function currentBallot(state: ContestState, admissions: Context["admissions"], id: string) {
  const admission = admissions.get(id);
  if (!admission || state.voterAdmissions?.[id] !== admission) return [];
  return state.votes[id] ?? [];
}

export function voted(context: Context, id: string, entries = candidates(context)) {
  return currentBallot(context.state, context.admissions, id).filter((entryId) => {
    const entry = entries.get(entryId);
    return entry && !entry.members.includes(id);
  });
}

export function completeScore(criteria: ContestConfig["criteria"], scores: Record<string, number>) {
  return (
    Object.keys(scores).length === criteria.length &&
    criteria.every(({ id, max }) => {
      const score = scores[id];
      return score !== undefined && Number.isInteger(score) && score >= 0 && score <= max;
    })
  );
}

export function scored(context: Context, id: string, entries = candidates(context)) {
  if (!isJudge(context, id)) return {};
  return Object.fromEntries(
    Object.entries(context.state.scores[id] ?? {}).filter(([entryId, scores]) => {
      const entry = entries.get(entryId);
      return entry && !entry.members.includes(id) && completeScore(context.config.criteria, scores);
    }),
  );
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

function placement(
  context: Context,
  entry: EntryResource & { team_id?: string | null },
  scores: ContestData["my_scores"][],
  votes: string[][],
): Placed {
  const totals = scores.flatMap((mine) => {
    const given = mine[entry.id];
    if (!given) return [];
    return [Object.values(given).reduce((sum, score) => sum + score, 0)];
  });
  const average = totals.length
    ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100
    : null;
  return {
    entry_id: entry.id,
    title: entry.title,
    team_id: entry.team_id ?? null,
    team_name: entry.team_name,
    owner: entry.owner,
    track: trackOf(context.config, context.state, entry.id),
    score: average,
    judged_by: totals.length,
    votes: votes.filter((list) => list.includes(entry.id)).length,
    rank: null,
  };
}

/** 分数、票数和投票人数只用仍可参赛的作品，一并固定在公布快照里。 */
export function tally(context: Context) {
  const entries = candidates(context);
  const scores = context.config.judges.map((id) => scored(context, id, entries));
  const votes = Object.keys(context.state.votes)
    .map((id) => voted(context, id, entries))
    .filter((list) => list.length);
  const rows = [...entries.values()].map((entry) => placement(context, entry, scores, votes));
  return { results: rankResults(rows), voterCount: votes.length };
}

export async function view(context: Context): Promise<ContestData> {
  const { state, config, actor, upstream, names } = context;
  const entries = upstream.entries ?? [];
  const placed =
    state.published?.results ?? (actor.role === "organizer" ? tally(context).results : null);
  const cards = await names([
    ...new Set([...entries, ...(placed ?? [])].map((entry) => entry.owner).filter(Boolean)),
  ]);
  const by = (item: { team_name: string | null; owner: string }) =>
    item.team_name ?? cards.get(item.owner) ?? "已注销";
  return {
    entries: entries.map((entry) => ({
      id: entry.id,
      title: entry.title,
      by: by(entry),
      track: trackOf(config, state, entry.id),
      mine: entry.members.includes(actor.userId),
    })),
    is_judge: isJudge(context, actor.userId),
    my_scores: scored(context, actor.userId),
    my_votes: voted(context, actor.userId),
    published_at: state.published?.at ?? null,
    results:
      placed?.map(({ team_id: _teamId, team_name, owner, ...row }) => ({
        ...row,
        by: by({ team_name, owner }),
      })) ?? null,
  };
}

export async function report(context: Context) {
  const { state, names } = context;
  const { results, voterCount } = state.published ?? tally(context);
  const judged = results.filter((row) => row.judged_by > 0).length;
  const cards = await names(results.map((row) => row.owner).filter(Boolean));
  return {
    metrics: [
      { label: "已有评分的项目", value: `${judged} / ${results.length}` },
      { label: "投票人数", value: voterCount === undefined ? "未记录" : String(voterCount) },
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
}
