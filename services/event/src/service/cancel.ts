import { CancelEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { events } from "../db";
import { recordSettings } from "../updates/record";
import { lockedRow, requireManager } from "./access";
import { notifyMembers } from "./changes";
import { present } from "./presentation";
import type { EventRuntime } from "./runtime";

/** 邀请码和报名记录留在原场，只停止后续推进和写入。重复提交不会改写第一次的原因。 */
export async function cancel(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  input: { confirm: true; reason?: string },
) {
  const { signups, db, clock } = runtime;
  const request = CancelEvent.safeParse(input);
  if (!request.success) throw new AppError("validation_failed", "请确认取消活动，原因最多 200 字");
  const result = await db.transaction(async (tx) => {
    const current = await lockedRow(tx, eventId);
    await requireManager(signups, userId, eventId, "own", tx);
    if (current.createdBy !== userId.toLowerCase())
      throw new AppError("forbidden", "只有创建者能取消活动");
    if (current.status === "cancelled") return current;
    if (current.status !== "published")
      throw new AppError("conflict", "草稿不能取消，可以直接删除");
    const now = clock();
    const [row] = await tx
      .update(events)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancellationReason: request.data.reason ?? "",
        changeRevision: current.changeRevision + 1,
        registrationPaused: true,
        phaseRevision: current.phaseRevision + 1,
        nextPhaseAt: null,
        manualPhase: null,
        activePhase: null,
        updatedAt: now,
      })
      .where(eq(events.id, current.id))
      .returning();
    await notifyMembers(signups, tx, row!, "event_cancelled");
    return recordSettings(tx, row!);
  });
  return present(signups, result, userId);
}
