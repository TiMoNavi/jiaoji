import { recordSettings } from "../updates/record";
import type { EventRuntime } from "./runtime";
import { lockedRow, notFound, requireEditable, requireManager } from "./access";
import { memberCan } from "@jiaoji/policy";
import { memberOf } from "./members";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { present } from "./presentation";

export async function readPoster(runtime: EventRuntime, userId: string, eventId: string) {
  const member = await memberOf(runtime.signups, eventId, userId);
  if (member?.event_id !== eventId || member.state !== "active") throw notFound();
  const [row] = await runtime.db
    .select({ status: events.status, settings: events.settings })
    .from(events)
    .where(eq(events.id, eventId));
  if (!row || (row.status === "draft" && !memberCan(member, "manage"))) throw notFound();
  return row.settings.poster_id ?? null;
}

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
    await requireManager(signups, userId, eventId, "manage", tx);
    requireEditable(current);
    const [next] = await tx
      .update(events)
      .set({
        settings: { ...current.settings, poster_id: posterId ?? undefined },
        updatedAt: clock(),
      })
      .where(eq(events.id, eventId))
      .returning();
    return { old: current.settings.poster_id ?? null, row: await recordSettings(tx, next!) };
  });
  return { old: result.old, event: await present(signups, result.row, userId) };
}
