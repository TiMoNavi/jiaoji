import type { Db } from "@jiaoji/db";
import type { NotificationTarget } from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { acceptsUpdates } from "./update-notice";
import { activities } from "./db";
import { canOpenReportNotification } from "./moderation/notifications";
import { scheduleChangeAvailable } from "./modules/schedule/changes";
import type { ActivityEvents, ActivitySignups } from "./service/types";
import { canOpenTeamNotification } from "./team/notifications";

export async function canOpenNotification(
  db: Pick<Db, "select">,
  signups: ActivitySignups,
  events: ActivityEvents | undefined,
  input: NotificationTarget & { user_id: string },
  clock: () => Date = () => new Date(),
) {
  const { kind, event_id, user_id, target_id } = input;
  if (
    !events ||
    !["team_request", "team_result", "report_result", "schedule", "activity_update"].includes(kind)
  )
    return false;
  const result = await events.gates({ event_ids: [event_id] });
  if (!result.events.some((event) => event.id === event_id && event.status === "published"))
    return false;
  if (kind === "report_result") return canOpenReportNotification(db, signups, input);
  if (kind !== "schedule" && kind !== "activity_update")
    return canOpenTeamNotification(db, signups, input);
  const { standing } = await signups.standing({ event_id, user_id });
  if (!standing) return false;
  const [row] = await db
    .select()
    .from(activities)
    .where(and(eq(activities.eventId, event_id), eq(activities.id, target_id)));
  if (kind === "activity_update") {
    const gate = result.events.find((item) => item.id === event_id);
    const now = clock();
    if (!gate || (gate.ends_at !== null && !(Date.parse(gate.ends_at) > now.getTime())))
      return false;
    return !!row && row.version === input.version && acceptsUpdates(row, now);
  }
  return scheduleChangeAvailable(row, input, true);
}
