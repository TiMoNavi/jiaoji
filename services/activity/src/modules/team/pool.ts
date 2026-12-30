import type { Db } from "@jiaoji/db";
import { and, eq } from "drizzle-orm";
import { activities } from "../../db";
import type { Snapshot } from "../../service/types";
import { active, type State } from "../../team/state";

/** 撤下的招募不再对外提供，原队员退出前仍然有队伍。 */
export async function unassigned(
  db: Pick<Db, "select">,
  eventId: string,
  members: Snapshot["members"],
) {
  const rows = await db
    .select({ state: activities.state })
    .from(activities)
    .where(
      and(eq(activities.eventId, eventId), eq(activities.kind, "team"), eq(activities.open, true)),
    );
  if (!rows.length) return null;
  const taken = new Set<string>();
  for (const row of rows) {
    const { teams } = active(row.state as State, members.roles, members.admissions);
    for (const team of Object.values(teams)) {
      for (const id of team.members) taken.add(id);
    }
  }
  return [...members.roles.keys()].filter((id) => !taken.has(id));
}
