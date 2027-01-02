import type { BoardState } from "../../board";
import type { EntryResource } from "../../framework";
import { active, type State as TeamState } from "../../team/state";
import type { Row, Snapshot } from "../../service/types";

/** 队伍暂停招募或撤下队名不解除成员关系。只核本次入场，旧职责不能在重入后恢复。 */
function currentTeams(board: Row, snapshot: Snapshot) {
  const source = snapshot.rows.find((row) => row.id === board.links.teams);
  if (!source) return undefined;
  const { roles, admissions } = snapshot.members;
  return active(source.state as TeamState, roles, admissions).teams;
}

/** 交件时的快照、曾经署名的成员、后来入队的人全部回避。不会新增公开署名。 */
export function contestEntries(board: Row, snapshot: Snapshot, entries: EntryResource[]) {
  const { entries: submissions } = board.state as BoardState;
  const teams = currentTeams(board, snapshot);
  return entries.map((entry) => {
    const submission = submissions[entry.id];
    if (!submission?.team_id) return entry;
    const team = teams?.[submission.team_id];
    const members = new Set([
      submission.owner,
      ...submission.members,
      ...(submission.formerAuthors ?? []),
      ...(team?.members ?? []),
    ]);
    return { ...entry, members: [...members] };
  });
}
