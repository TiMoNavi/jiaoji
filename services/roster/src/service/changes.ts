import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import type { Transaction } from "./types";

export async function recordRosterChange(tx: Transaction, eventId: string) {
  await tx
    .insert(outbox)
    .values(outboxMessage("event.roster.changed", eventId, { event_id: eventId }));
}
