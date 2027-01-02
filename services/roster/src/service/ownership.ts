import { AppError } from "@jiaoji/server";
import { and, eq, isNull, or } from "drizzle-orm";
import { entries, studentApplications, registrationClearances } from "../db";
import { recordRosterChange } from "./changes";
import type { Entry, Transaction } from "./types";

// 未选中的人仍只看到中性回执，不能通过回执消失与否猜出所填学号是否匹配。
async function closeApplications(tx: Transaction, entry: Entry, userId: string) {
  await tx
    .delete(studentApplications)
    .where(
      and(eq(studentApplications.eventId, entry.eventId), eq(studentApplications.userId, userId)),
    );
  await tx
    .update(studentApplications)
    .set({ entryId: null })
    .where(
      and(
        eq(studentApplications.eventId, entry.eventId),
        eq(studentApplications.entryId, entry.id),
      ),
    );
}

export async function markClaimed(tx: Transaction, entry: Entry, userId: string, claimedAt: Date) {
  const sameClaimant = entry.claimedBy
    ? eq(entries.claimedBy, entry.claimedBy)
    : isNull(entries.claimedBy);
  const sameAttempt = entry.claimedAt
    ? eq(entries.claimedAt, entry.claimedAt)
    : isNull(entries.claimedAt);
  const [reserved] = await tx
    .update(entries)
    .set({ status: "claimed", claimedBy: userId, claimedAt, legacyAdmissionUserId: null })
    .where(
      and(eq(entries.id, entry.id), eq(entries.status, entry.status), sameClaimant, sameAttempt),
    )
    .returning();
  if (!reserved) throw new AppError("conflict", "这行名单已变动，请刷新后重试");
  await tx
    .update(entries)
    .set({ legacyAdmissionUserId: null })
    .where(and(eq(entries.eventId, entry.eventId), eq(entries.legacyAdmissionUserId, userId)));
  await tx
    .delete(registrationClearances)
    .where(
      and(
        eq(registrationClearances.eventId, entry.eventId),
        or(eq(registrationClearances.entryId, entry.id), eq(registrationClearances.userId, userId)),
      ),
    );
  await closeApplications(tx, entry, userId);
  await recordRosterChange(tx, entry.eventId);
  return reserved;
}
