import type { Db } from "@jiaoji/db";
import type { NotificationTarget } from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { activities } from "../../db";
import { membersOf } from "../../service/states";
import type { ActivitySignups } from "../../service/types";
import { active, type State, type Team } from "../../team/state";

type Target = NotificationTarget & { user_id: string };

function visible(team: Team, { kind, user_id, target_id }: Target) {
  if (kind === "team_request") {
    if (team.leader !== user_id) return false;
    return Object.keys(team.applicants).some((id) => {
      const application = team.applications?.[id];
      return application?.id === target_id && application.status === "pending";
    });
  }
  const result = team.applications?.[user_id];
  return result?.id === target_id && (result.status === "accepted" || result.status === "rejected");
}

/** 通知只保存业务引用。每次打开都重新确认入场、板块开关、当前队长和申请状态。 */
export async function canOpenTeamNotification(
  db: Pick<Db, "select">,
  signups: ActivitySignups,
  input: Target,
): Promise<boolean> {
  if (input.kind !== "team_request" && input.kind !== "team_result") return false;
  if (input.version !== (input.kind === "team_request" ? 1 : 2)) return false;
  const { event_id, user_id } = input;
  const { standing } = await signups.standing({ event_id, user_id });
  if (!standing) return false;
  const { roles, admissions } = await membersOf({ signups }, event_id);
  if (!roles.has(user_id)) return false;
  const rows = await db
    .select({ state: activities.state })
    .from(activities)
    .where(
      and(eq(activities.eventId, event_id), eq(activities.kind, "team"), eq(activities.open, true)),
    );
  return rows.some((row) => {
    const { teams } = active(row.state as State, roles, admissions);
    return Object.values(teams).some((team) => !team.hidden && visible(team, input));
  });
}
