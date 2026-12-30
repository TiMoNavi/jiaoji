import {
  contestSource,
  contestScoring,
  type ContestConfig,
  type ContestResult,
  type ContestData,
} from "@jiaoji/schema";
import type { EntryResource, ModuleContext } from "../../framework";
import { isUpcoming } from "../../opening";

type Placed = Omit<ContestResult, "by"> & {
  team_id?: string | null;
  team_name: string | null;
  owner: string;
};
export type Recorded = NonNullable<ContestData["manual"]>[number];

export interface ContestState {
  judgeAdmissions?: Record<string, string>;
  voterAdmissions?: Record<string, string>;
  criteriaLocked?: boolean;
  scores: Record<string, Record<string, Record<string, number>>>;
  votes: Record<string, string[]>;
  tracks: Record<string, string>;
  manual?: Record<string, Recorded>;
  // 删除来源后，仅保留已计分对象的回避关系和原编号，处理后到的撤下请求。
  detached?: { source: string; authors: Record<string, string[]>; teams: Record<string, string> };
  published: { at: string; results: Placed[]; voterCount?: number } | null;
}
export type Context = ModuleContext<ContestConfig, ContestState>;

export function isJudge({ config, state, admissions }: Context, id: string) {
  const admission = admissions.get(id);
  return (
    ["combined", "jury"].includes(contestScoring(config)) &&
    Boolean(admission && config.judges.includes(id) && state.judgeAdmissions?.[id] === admission)
  );
}

export function acceptsVotes(config: ContestConfig) {
  return ["combined", "audience"].includes(contestScoring(config)) && config.audience_votes > 0;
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
  if (!acceptsVotes(context.config)) return [];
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

function trackOf({ config, state }: Context, id: string) {
  const track = state.tracks[id] ?? config.entrants?.find((row) => row.id === id)?.track ?? "";
  return config.tracks.includes(track) ? track : "";
}

function rankTrack(rows: Placed[], method: ReturnType<typeof contestScoring>) {
  // 手录名次优先。同一赛道只填分数时自动排名，只填比分时照录，不猜胜负。
  const explicit = method === "manual" && rows.some((row) => row.rank !== null);
  const value = (row: Placed) => (method === "audience" ? row.votes : row.score);
  if (!explicit) {
    for (const row of rows) {
      const current = value(row);
      if (current !== null)
        row.rank = 1 + rows.filter((other) => (value(other) ?? -1) > current).length;
    }
  }
  return rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.votes - a.votes);
}

function rankResults(rows: Placed[], config: ContestConfig) {
  const grouped = new Map<string, Placed[]>();
  for (const row of rows) {
    const track = grouped.get(row.track) ?? [];
    track.push(row);
    grouped.set(row.track, track);
  }
  return [...grouped]
    .sort(([a], [b]) => a.localeCompare(b, "zh-CN"))
    .flatMap(([, track]) => rankTrack(track, contestScoring(config)));
}

function placement(
  context: Context,
  entry: EntryResource,
  scores: ContestData["my_scores"][],
  votes: string[][],
): Placed {
  const totals = scores.flatMap((mine) => {
    const given = mine[entry.id];
    return given ? [Object.values(given).reduce((sum, score) => sum + score, 0)] : [];
  });
  const average = totals.length
    ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100
    : null;
  const record =
    contestScoring(context.config) === "manual" ? context.state.manual?.[entry.id] : undefined;
  return {
    entry_id: entry.id,
    title: entry.title,
    team_id: entry.team_id ?? null,
    team_name: entry.team_name,
    owner: entry.owner,
    track: trackOf(context, entry.id),
    score: record?.score ?? average,
    judged_by: totals.length,
    votes: votes.filter((mine) => mine.includes(entry.id)).length,
    rank: record?.rank ?? null,
    ...(record?.scoreline && { scoreline: record.scoreline }),
  };
}

export function tally(context: Context) {
  const entries = candidates(context);
  const scores = context.config.judges.map((id) => scored(context, id, entries));
  const votes = Object.keys(context.state.votes)
    .map((id) => voted(context, id, entries))
    .filter((list) => list.length);
  const rows = [...entries.values()].map((entry) => placement(context, entry, scores, votes));
  return { results: rankResults(rows, context.config), voterCount: votes.length };
}

async function captions(context: Context, entries: EntryResource[], placed: Placed[]) {
  const members = contestSource(context.config) === "members";
  const present = new Set(entries.map((entry) => entry.id));
  const ids = [
    ...entries.map((entry) => entry.owner),
    ...placed.filter((item) => !members || present.has(item.entry_id)).map((item) => item.owner),
  ].filter(Boolean);
  const cards = await context.names([...new Set(ids)]);
  return (item: Placed | EntryResource) => {
    if (!members)
      return { title: item.title, by: item.team_name ?? cards.get(item.owner) ?? "已注销" };
    const id = "entry_id" in item ? item.entry_id : item.id;
    const title = present.has(id) ? (cards.get(item.owner) ?? "参赛者") : "已离场的参赛者";
    return { title, by: "" };
  };
}

function publicResult(item: Placed, caption: { title: string; by: string }): ContestResult {
  const { entry_id, track, rank, score, judged_by, votes, scoreline } = item;
  return {
    entry_id,
    ...caption,
    track,
    rank,
    score,
    judged_by,
    votes,
    ...(scoreline && { scoreline }),
  };
}

function canDisplay(context: Context) {
  const source = contestSource(context.config);
  return (
    context.open && !isUpcoming(context.config, context.now) && !context.closedSources?.has(source)
  );
}

function hidden(): ContestData {
  return {
    entries: [],
    is_judge: false,
    my_scores: {},
    my_votes: [],
    published_at: null,
    results: null,
  };
}

async function forAssistant(context: Context, entries: EntryResource[]): Promise<ContestData> {
  const { published } = context.state;
  const view = { ...hidden(), entry_count: entries.length, published_at: published?.at ?? null };
  const source = contestSource(context.config);
  if (!published || source === "manual" || source === "members") return view;
  const caption = await captions(context, [], published.results);
  return { ...view, results: published.results.map((item) => publicResult(item, caption(item))) };
}

export async function view(context: Context): Promise<ContestData> {
  const { state, actor, upstream, config } = context;
  const manager = actor.role === "organizer" && !actor.purpose;
  if (!manager && !canDisplay(context)) return hidden();
  const restricted = !manager && contestSource(config) === "members";
  if (restricted && !(await context.canViewMembers?.())) return hidden();
  if (actor.purpose) return upstream.entries ? forAssistant(context, upstream.entries) : hidden();
  const entries = upstream.entries ?? [];
  const placed = state.published?.results ?? (manager ? tally(context).results : null);
  const caption = await captions(context, entries, placed ?? []);
  // 查询昵称期间主办方也能收回名单范围。
  if (restricted && !(await context.canViewMembers?.())) return hidden();
  const manual =
    manager && contestScoring(config) === "manual"
      ? entries.flatMap((entry) => state.manual?.[entry.id] ?? [])
      : undefined;
  return {
    entries: entries.map((entry) => ({
      id: entry.id,
      ...caption(entry),
      track: trackOf(context, entry.id),
      mine: entry.members.includes(actor.userId),
    })),
    is_judge: isJudge(context, actor.userId),
    my_scores: scored(context, actor.userId),
    my_votes: voted(context, actor.userId),
    published_at: state.published?.at ?? null,
    results: placed?.map((item) => publicResult(item, caption(item))) ?? null,
    ...(manual && { manual }),
  };
}

function statistic(results: Placed[], mode: ReturnType<typeof contestScoring>) {
  const judged = results.filter((row) => row.judged_by > 0).length;
  return mode === "manual"
    ? {
        label: "已录入成绩",
        value: String(
          results.filter((row) => row.rank || row.score !== null || row.scoreline).length,
        ),
      }
    : mode === "audience"
      ? { label: "参赛数", value: String(results.length) }
      : { label: "已有评分的项目", value: judged + " / " + results.length };
}
export async function report(context: Context) {
  const { state, config } = context;
  const { results, voterCount } = state.published ?? tally(context);
  const caption = await captions(context, context.upstream.entries ?? [], results);
  const mode = contestScoring(config);
  const manual = mode === "manual";
  return {
    metrics: [
      statistic(results, mode),
      { label: "投票人数", value: voterCount === undefined ? "未记录" : String(voterCount) },
      { label: "名次", value: state.published ? "已公布" : "未公布" },
    ],
    table: {
      columns: [
        "赛道",
        "名次",
        "项目",
        "队伍或个人",
        manual ? "得分" : "平均分",
        "评委数",
        "票数",
        ...(manual ? ["比分"] : []),
      ],
      rows: results.map((row) => [
        row.track,
        row.rank === null ? "" : String(row.rank),
        caption(row).title,
        caption(row).by,
        row.score === null ? "" : String(row.score),
        String(row.judged_by),
        String(row.votes),
        ...(manual ? [row.scoreline ?? ""] : []),
      ]),
    },
  };
}
