import { memberCan } from "@jiaoji/policy";
import type { NotificationTarget } from "@jiaoji/schema";
import { and, eq, sql } from "drizzle-orm";
import { events } from "../db";
import type { PlazaRuntime } from "../plaza/runtime";
import { memberOf } from "../service/members";
import { reminderAt } from "./window";

export async function reminderAvailable(
  runtime: PlazaRuntime,
  target: NotificationTarget & { user_id: string },
) {
  if (target.target_id !== target.event_id) return false;
  const member = await memberOf(runtime.signups, target.event_id, target.user_id);
  if (
    member?.event_id !== target.event_id ||
    member.state !== "active" ||
    !memberCan(member, "manage")
  )
    return false;
  const [event] = await runtime.db
    .select({
      end: sql<string | null>`${events.info}->>'ends_at'`,
      stage: events.reminderStage,
    })
    .from(events)
    .where(
      and(
        eq(events.id, target.event_id),
        eq(events.status, "published"),
        eq(events.retentionRevision, target.version),
      ),
    );
  if (!event) return false;
  const window = reminderAt(event.end, runtime.clock());
  return window?.kind === target.kind && window.stage === event.stage;
}
