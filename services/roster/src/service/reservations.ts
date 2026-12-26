import { AppError } from "@jiaoji/server";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { claimReservations, entries, studentApplications, registrationClearances } from "../db";
import { rosterTransaction } from "./locking";
import type { RosterRuntime } from "./runtime";
import type { Entry, Transaction } from "./types";

type Reservation = typeof claimReservations.$inferSelect;
type Scope = { userId?: string; entryId?: string };

// 超出所有内部调用的正常时间。服务意外中断时，下一次核验可以接管。
const reservationMs = 60_000;

function scope(eventId: string, { userId, entryId }: Scope) {
  return and(
    eq(claimReservations.eventId, eventId),
    or(
      userId ? eq(claimReservations.userId, userId) : undefined,
      entryId ? eq(claimReservations.entryId, entryId) : undefined,
    ),
  );
}

type Reader = Pick<RosterRuntime["db"], "select">;

export async function isReserved(tx: Reader, eventId: string, now: Date, target: Scope = {}) {
  const [active] = await tx
    .select({ id: claimReservations.entryId })
    .from(claimReservations)
    .where(and(scope(eventId, target), gt(claimReservations.expiresAt, now)))
    .limit(1);
  return Boolean(active);
}

export async function assertAvailable(tx: Reader, eventId: string, now: Date, target: Scope = {}) {
  if (await isReserved(tx, eventId, now, target))
    throw new AppError("conflict", "正在确认名单入场，请稍后刷新再试");
}

export async function reserve(tx: Transaction, entry: Entry, userId: string, now: Date) {
  const { id: entryId, eventId } = entry;
  const target = { userId, entryId };
  await assertAvailable(tx, eventId, now, target);
  const expired = await tx
    .delete(claimReservations)
    .where(and(scope(eventId, target), lte(claimReservations.expiresAt, now)))
    .returning();
  const [reservation] = await tx
    .insert(claimReservations)
    .values({
      eventId,
      userId,
      entryId,
      expiresAt: new Date(now.getTime() + reservationMs),
    })
    .returning();
  if (!reservation) throw new AppError("conflict", "暂未取得名单核验资格，请稍后重试");
  const recovering = expired.some(
    (row) => row.entryId === entryId && row.userId === userId.toLowerCase(),
  );
  return { reservation, recovering };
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
    .set({ status: "claimed", claimedBy: userId, claimedAt })
    .where(
      and(eq(entries.id, entry.id), eq(entries.status, entry.status), sameClaimant, sameAttempt),
    )
    .returning();
  if (!reserved) throw new AppError("conflict", "这行名单已变动，请刷新后重试");
  await tx
    .delete(registrationClearances)
    .where(
      and(
        eq(registrationClearances.eventId, entry.eventId),
        or(eq(registrationClearances.entryId, entry.id), eq(registrationClearances.userId, userId)),
      ),
    );
  // 同一行的其它申请，以及本账号在本场的其它申请，均不能再批准。
  await tx
    .delete(studentApplications)
    .where(
      and(
        eq(studentApplications.eventId, entry.eventId),
        or(eq(studentApplications.entryId, entry.id), eq(studentApplications.userId, userId)),
      ),
    );
  return reserved;
}

function thisAttempt(reservation: Reservation) {
  return and(
    eq(claimReservations.entryId, reservation.entryId),
    eq(claimReservations.userId, reservation.userId),
    eq(claimReservations.attemptId, reservation.attemptId),
  );
}

export async function release(runtime: RosterRuntime, reservation: Reservation) {
  const clear = () =>
    rosterTransaction(runtime, reservation.eventId, async (tx) => {
      await tx.delete(claimReservations).where(thisAttempt(reservation));
    });
  try {
    await clear();
  } catch {
    try {
      await clear();
    } catch {
      throw new AppError("unavailable", "未能清理本次入场申请，请稍后重新核验");
    }
  }
}

// 只有原请求还持有效标记时才确认归属。计时结束后的迟到响应不能撤销或提交新请求。
export async function commit(runtime: RosterRuntime, reservation: Reservation, entry: Entry) {
  try {
    await rosterTransaction(runtime, reservation.eventId, async (tx) => {
      const now = runtime.clock();
      const [held] = await tx
        .delete(claimReservations)
        .where(and(thisAttempt(reservation), gt(claimReservations.expiresAt, now)))
        .returning({ id: claimReservations.entryId });
      if (!held) throw new AppError("conflict", "本次核验已过期，请刷新后重新核验");
      if (entry.status !== "claimed") await markClaimed(tx, entry, reservation.userId, now);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法确认名单归属，请稍后刷新再试");
  }
}
