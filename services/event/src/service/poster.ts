import type { EventRuntime } from "./runtime";
import { lockedRow, requireManager } from "./access";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { present } from "./presentation";

/** 图片归分享服务存取，这里只记当前用哪一张 */
export async function setPoster(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  posterId: string | null,
) {
  const { signups, db, clock } = runtime;

  await requireManager(signups, userId, eventId);
  const result = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    const [next] = await tx
      .update(events)
      .set({
        settings: { ...current.settings, poster_id: posterId ?? undefined },
        updatedAt: clock(),
      })
      .where(eq(events.id, eventId))
      .returning();
    return { old: current.settings.poster_id ?? null, row: next! };
  });
  return { old: result.old, event: await present(signups, result.row, userId) };
}
