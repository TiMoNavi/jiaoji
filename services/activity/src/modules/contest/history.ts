import { type ContestConfig, type ManualEntrant } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { shown, type BoardState } from "../../board";
import type { Row, Snapshot } from "../../service/types";
import type { RecordRow } from "../../moderation/records";
import { active, type State as TeamState } from "../../team/state";
import { contestEntries } from "../board/authors";
import type { ContestState } from "./results";
import { marked } from "./configuration";

function scoredItems(row: Row, source: Row, snapshot: Snapshot, used: Set<string>) {
  const { roles, admissions } = snapshot.members;
  if (row.links.teams === source.id) {
    const { teams } = active(source.state as TeamState, roles, admissions);
    return Object.entries(teams).flatMap(([id, t]) =>
      !t.hidden && used.has(id) ? [{ id, title: t.name, members: t.members, team_id: id }] : [],
    );
  }
  const entries = shown(source.state as BoardState, roles, admissions)
    .filter(([id]) => used.has(id))
    .map(([id, entry]) => ({ ...entry, id }));
  return contestEntries(source, snapshot, entries);
}

// 不复制作品简介、申请等。只保留正在使用的参赛编号、题名和回避关系，已公布的名次另存。
export function detach(row: Row, source: Row, snapshot: Snapshot) {
  const state = row.state as ContestState;
  const config = row.config as ContestConfig;
  const kept = scoredItems(row, source, snapshot, marked(state));
  const entrants: ManualEntrant[] = [];
  const detached: NonNullable<ContestState["detached"]> = {
    source: source.id,
    authors: {},
    teams: {},
  };
  if (kept.length > 500)
    throw new AppError("conflict", "已有成绩的参赛对象超过手录名单上限，请先关闭来源并保留记录");
  for (const entry of kept) {
    entrants.push({ id: entry.id, title: entry.title });
    detached.authors[entry.id] = entry.members;
    if (entry.team_id) detached.teams[entry.id] = entry.team_id;
  }
  return {
    config: { ...config, source: "manual", entrants },
    links: {},
    state: { ...state, detached },
  };
}

function forgetBallots(state: ContestState, id: string) {
  let changed = Object.hasOwn(state.tracks, id);
  if (state.manual?.[id]) {
    delete state.manual[id];
    changed = true;
  }
  delete state.tracks[id];
  for (const scores of Object.values(state.scores)) {
    if (!Object.hasOwn(scores, id)) continue;
    delete scores[id];
    changed = true;
  }
  for (const [userId, votes] of Object.entries(state.votes)) {
    if (!votes.includes(id)) continue;
    state.votes[userId] = votes.filter((entryId) => entryId !== id);
    if (!state.votes[userId]?.length) delete state.votes[userId];
    changed = true;
  }
  return changed;
}

type Placement = NonNullable<ContestState["published"]>["results"][number];

function referencesTeam(placed: Placement, board: Row | undefined, report: RecordRow) {
  if (placed.team_id) return placed.team_id === report.targetId;
  if (!placed.owner && placed.team_id === null && placed.team_name === "已撤下") return false;
  if (board?.links.teams !== report.activityId || !placed.team_name) return false;
  const { entries } = board.state as BoardState;
  const entry = entries[placed.entry_id];
  // 早期快照没有队伍编号，作品已被撤回时无法核实归属，保留成绩但隐去队名。
  return !entry || entry.team_id === report.targetId;
}

function withdrawEntrant(row: Row, report: RecordRow, state: ContestState) {
  const { targetId: id, activityId } = report;
  const slot = report.targetKind === "project" ? "entries" : "teams";
  if (row.links[slot] !== activityId && state.detached?.source !== activityId) return false;
  const changed = forgetBallots(state, id);
  if (!state.detached || !Object.hasOwn(state.detached.authors, id)) return changed;
  const config = row.config as ContestConfig;
  delete state.detached.authors[id];
  delete state.detached.teams[id];
  row.config = { ...config, entrants: config.entrants?.filter((item) => item.id !== id) };
  row.version++;
  return true;
}

export function redact(row: Row, report: RecordRow, rows: Row[]) {
  const state = row.state as ContestState;
  const project = report.targetKind === "project";
  const board = rows.find((other) => other.id === row.links.entries);
  const direct =
    (project ? row.links.entries : row.links.teams) === report.activityId ||
    state.detached?.source === report.activityId;
  let changed = withdrawEntrant(row, report, state);
  for (const placed of state.published?.results ?? []) {
    const original = direct && placed.entry_id === report.targetId;
    if (!original && (project || !referencesTeam(placed, board, report))) continue;
    if (original) placed.title = project ? "已撤下项目" : "已撤下队伍";
    placed.team_name = project ? "已撤下" : "已撤下队伍";
    placed.team_id = null;
    placed.owner = "";
    changed = true;
  }
  return changed;
}

export function forget(state: ContestState, userId: string) {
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
  const next = { ...state, judgeAdmissions, voterAdmissions, scores, votes, published };
  if (state.detached) {
    const entries = Object.entries(state.detached.authors);
    const authors = Object.fromEntries(
      entries.map(([id, users]) => [id, users.filter((uid) => uid !== userId)]),
    );
    next.detached = { ...state.detached, authors };
  }
  return next;
}
