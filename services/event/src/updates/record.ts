import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import type { EventRow, Transaction } from "../service/types";

export async function recordSettings(tx: Transaction, row: EventRow) {
  await tx
    .insert(outbox)
    .values(outboxMessage("event.settings.changed", row.id, { event_id: row.id }));
  return row;
}

export async function recordReportChange(tx: Transaction, eventId: string) {
  await tx
    .insert(outbox)
    .values(outboxMessage("event.reports.changed", eventId, { event_id: eventId }));
}
