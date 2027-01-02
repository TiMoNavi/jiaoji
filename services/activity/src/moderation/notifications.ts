import { outbox, type Db } from "@jiaoji/db";
import { outboxMessage, type NotificationTarget } from "@jiaoji/schema";
import { and, eq, ne } from "drizzle-orm";
import { contentReports as reports } from "../db";
import type { ActivitySignups, Transaction } from "../service/types";
import type { RecordRow } from "./records";

export async function recordReportChange(tx: Transaction, eventId: string) {
  await tx
    .insert(outbox)
    .values(outboxMessage("event.reports.changed", eventId, { event_id: eventId }));
}

export async function notify(tx: Transaction, resolved: RecordRow[]) {
  const requests = resolved.map((row) =>
    outboxMessage("notification.requested", row.eventId, {
      kind: "report_result",
      event_id: row.eventId,
      target_id: row.id,
      version: row.version,
      recipient_ids: [row.reporterId],
      occurred_at: row.resolvedAt!.toISOString(),
    }),
  );
  if (requests.length) await tx.insert(outbox).values(requests);
}

/** 通知只指向本人的处理记录，不包含原文、被举报者和处理人的身份。 */
export async function canOpenReportNotification(
  db: Pick<Db, "select">,
  signups: Pick<ActivitySignups, "standing">,
  input: NotificationTarget & { user_id: string },
) {
  if (input.kind !== "report_result") return false;
  const { user_id, event_id, target_id, version } = input;
  const { standing } = await signups.standing({ event_id, user_id });
  if (!standing) return false;
  const [found] = await db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.eventId, event_id),
        eq(reports.id, target_id),
        eq(reports.reporterId, user_id),
        eq(reports.version, version),
        ne(reports.status, "pending"),
      ),
    );
  return Boolean(found);
}
