import { asc, eq } from "drizzle-orm";
import { activities } from "../db";
import type { BoardState } from "../board";
import type { ContestState } from "../contest";
import type { Row, Transaction } from "../service/types";
import type { State as TeamState } from "../team/state";
import type { RecordRow } from "./records";

function removeRecruitment(state: TeamState, id: string) {
  const team = state.teams[id];
  if (!team || team.hidden) return false;
  const { leader, members } = team;
  const admissions = Object.fromEntries(
    Object.entries(team.admissions ?? {}).filter(([userId]) => members.includes(userId)),
  );
  state.teams[id] = {
    name: "已撤下队伍",
    hidden: true,
    recruiting: "",
    gaps: [],
    leader,
    members,
    admissions,
    applicants: {},
    applications: {},
  };
  return true;
}

function removeFromBoard(row: Row, report: RecordRow) {
  const { entries } = row.state as BoardState;
  if (report.targetKind === "project") {
    if (row.id !== report.activityId || !entries[report.targetId]) return false;
    delete entries[report.targetId];
    return true;
  }
  if (row.links.teams !== report.activityId) return false;
  let changed = false;
  for (const entry of Object.values(entries)) {
    if (entry.team_id !== report.targetId) continue;
    entry.team_name = null;
    changed = true;
  }
  return changed;
}

function forgetBallots(state: ContestState, id: string) {
  let changed = Object.hasOwn(state.tracks, id);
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

function redactContest(row: Row, report: RecordRow, rows: Row[]) {
  const state = row.state as ContestState;
  const project = report.targetKind === "project";
  const board = rows.find((other) => other.id === row.links.entries && other.kind === "board");
  let changed = project && forgetBallots(state, report.targetId);
  for (const placed of state.published?.results ?? []) {
    if (project ? placed.entry_id !== report.targetId : !referencesTeam(placed, board, report))
      continue;
    if (project) placed.title = "已撤下项目";
    placed.team_name = project ? "已撤下" : "已撤下队伍";
    placed.team_id = null;
    placed.owner = "";
    changed = true;
  }
  return changed;
}

function removeContent(row: Row, report: RecordRow, rows: Row[]) {
  if (row.kind === "team" && row.id === report.activityId && report.targetKind === "team")
    return removeRecruitment(row.state as TeamState, report.targetId);
  if (row.kind === "board") return removeFromBoard(row, report);
  if (row.kind === "contest") return redactContest(row, report, rows);
  return false;
}

/** 撤下直接改源数据及公布快照，不依赖举报人保留账号。按固定顺序锁住同场板块，
 * 防止并发投稿、投票或公布把旧文案写回去。 */
export async function hideContent(tx: Transaction, report: RecordRow, now: Date) {
  const rows = await tx
    .select()
    .from(activities)
    .where(eq(activities.eventId, report.eventId))
    .orderBy(asc(activities.id))
    .for("update");
  for (const row of rows) {
    if (!removeContent(row, report, rows)) continue;
    await tx
      .update(activities)
      .set({ state: row.state, updatedAt: now })
      .where(eq(activities.id, row.id));
  }
}
