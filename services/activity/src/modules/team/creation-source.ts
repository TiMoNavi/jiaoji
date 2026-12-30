import { TeamConfig } from "@jiaoji/schema";
import { AppError, draftReference } from "@jiaoji/server";
import { active, teamOf, type State } from "../../team/state";
import type { Row, Snapshot } from "../../service/types";
import { notFound } from "../../service/permissions";
import team from "./index";

function own(row: Row, { actor, members }: Omit<Snapshot, "rows">) {
  if (row.kind !== team.kind || !row.open) throw notFound();
  const available = active(row.state as State, members.roles, members.admissions);
  const id = teamOf(available, actor.userId);
  return id ? { id, item: available.teams[id]! } : undefined;
}

export const createTeamDraft = {
  kind: team.kind,
  action: "create",
  read(row: Row, snapshot: Omit<Snapshot, "rows">, now: Date) {
    const config = TeamConfig.parse(row.config);
    if (config.closes_at && Date.parse(config.closes_at) <= now.getTime())
      throw new AppError("conflict", "组队已经截止");
    if (own(row, snapshot)) throw new AppError("conflict", "你已经在一支队伍里了");
    return { brief: true } as const;
  },
};

/** 只取此作品实际连接的队伍，申请留言、其他队员、分工和身份都不返回。 */
export function ownTeamText(row: Row, snapshot: Omit<Snapshot, "rows">) {
  const member = own(row, snapshot);
  if (!member || member.item.hidden) throw new AppError("conflict", "请先加入本场的队伍");
  const { name, idea, recruiting, progress, membership } = member.item;
  const text = [name, idea, recruiting, progress]
    .filter((value) => value && draftReference(value))
    .join("\n");
  return {
    source: text && draftReference(text) ? text : undefined,
    binding: [row.id, row.version, member.id, membership?.[snapshot.actor.userId]],
  };
}
