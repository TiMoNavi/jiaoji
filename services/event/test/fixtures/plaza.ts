import { eq } from "drizzle-orm";
import { outbox } from "@jiaoji/db";
import type { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest } from "@jiaoji/schema";

type Memory = Awaited<ReturnType<typeof createTestDb>>;

export async function plazaNotifications(memory: Memory, eventId: string) {
  const rows = await memory.db
    .select()
    .from(outbox)
    .where(eq(outbox.topic, "notification.requested"))
    .orderBy(outbox.id);
  return rows
    .map((row) => NotificationRequest.parse(row.payload))
    .filter(
      (item) =>
        item.event_id === eventId &&
        (item.kind === "announcement" || item.kind === "report_result"),
    );
}
