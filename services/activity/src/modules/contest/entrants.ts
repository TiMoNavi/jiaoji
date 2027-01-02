import { createHash } from "node:crypto";
import { contestSource, type ContestConfig } from "@jiaoji/schema";
import type { EntryResource, Resources } from "../../framework";
import type { Row, Snapshot } from "../../service/types";
import { contestEntries } from "../board/authors";
import type { ContestState } from "./results";

// 名单每次从本场重新生成。公开参赛编号不暴露账号或入场号，重新入场后也不接收上一轮的票分。
function participantId(activity: string, admission: string) {
  const hex = createHash("sha256")
    .update(activity + "/" + admission)
    .digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "8" + hex.slice(13, 16),
    "a" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
}

function participants(row: Row, { members }: Snapshot): EntryResource[] {
  const entries: EntryResource[] = [];
  for (const [user, role] of members.roles) {
    const admission = members.admissions.get(user);
    if (role !== "member" || !admission) continue;
    entries.push({
      id: participantId(row.id, admission),
      title: "",
      summary: "",
      owner: user,
      members: [user],
      team_name: null,
    });
  }
  return entries;
}

function handEntered(config: ContestConfig, state: ContestState): EntryResource[] {
  return (config.entrants ?? []).map(({ id, title, by }) => ({
    id,
    title,
    summary: "",
    team_name: by ?? "",
    owner: "",
    members: state.detached?.authors[id] ?? [],
  }));
}

export function prepareResources(row: Row, snapshot: Snapshot, upstream: Partial<Resources>) {
  const config = row.config as ContestConfig;
  switch (contestSource(config)) {
    case "members":
      upstream.entries = participants(row, snapshot);
      break;
    case "manual":
      upstream.entries = handEntered(config, row.state as ContestState);
      break;
    case "teams":
      upstream.entries = upstream.teams?.map(({ id, name, members }) => ({
        id,
        title: name,
        summary: "",
        team_id: id,
        team_name: "",
        owner: "",
        members,
      }));
      break;
    case "entries": {
      const board = snapshot.rows.find((item) => item.id === row.links.entries);
      if (board && upstream.entries)
        upstream.entries = contestEntries(board, snapshot, upstream.entries);
    }
  }
}
