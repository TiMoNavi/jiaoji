import type { BoardState } from "../board";
import type { EntryResource } from "../framework";
import { active, type State as TeamState } from "../team/state";
import type { Row, Snapshot } from "./types";

/** 当前入场、尚未离队才算本队。关闭招募或撤下队名不会解除成员关系。 */
function currentTeams(board: Row, snapshot: Snapshot) {
  const source = snapshot.rows.find((row) => row.kind === "team" && row.id === board.links.teams);
  if (!source) return undefined;
  const { roles, admissions } = snapshot.members;
  return active(source.state as TeamState, roles, admissions).teams;
}

/** 仅比赛内部使用。交件署名、看板编辑权、推荐资料及报表都沿用各自原有口径。 */
export function contestEntries(board: Row, snapshot: Snapshot, entries: EntryResource[]) {
  const { entries: submissions } = board.state as BoardState;
  const teams = currentTeams(board, snapshot);
  return entries.map((entry) => {
    const submission = submissions[entry.id];
    if (!submission?.team_id) return entry;
    const team = teams?.[submission.team_id];
    const members = new Set([
      submission.owner,
      ...entry.members,
      ...(submission.formerAuthors ?? []),
      ...(team?.members ?? []),
    ]);
    return { ...entry, members: [...members] };
  });
}
