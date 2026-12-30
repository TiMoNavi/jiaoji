import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import type { Transaction } from "./types";

// 每人的决定独立计次。同一时刻被拒再获批也不能合成一条消息。
export async function notifyDecisions(
  tx: Transaction,
  eventId: string,
  userIds: string[],
  now: Date,
  kind: "approval" | "waitlist_promoted" = "approval",
) {
  if (!userIds.length) return;
  if (userIds.length > 5000) {
    for (let i = 0; i < userIds.length; i += 5000) {
      await notifyDecisions(tx, eventId, userIds.slice(i, i + 5000), now, kind);
    }
    return;
  }
  const changed = await tx
    .update(eventMembers)
    .set({ decisionRevision: sql`${eventMembers.decisionRevision} + 1` })
    .where(and(eq(eventMembers.eventId, eventId), inArray(eventMembers.userId, userIds)))
    .returning({ id: eventMembers.userId, version: eventMembers.decisionRevision });
  const groups = new Map<number, string[]>();
  for (const { id, version } of changed) {
    const users = groups.get(version) ?? [];
    users.push(id);
    groups.set(version, users);
  }
  const event_id = eventId.toLowerCase();
  const messages = [...groups].map(([version, recipient_ids]) =>
    outboxMessage("notification.requested", event_id, {
      event_id,
      kind,
      target_id: event_id,
      version,
      recipient_ids,
      occurred_at: now.toISOString(),
    }),
  );
  if (messages.length) await tx.insert(outbox).values(messages);
}
