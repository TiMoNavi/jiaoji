import type { Db } from "@jiaoji/db";
import type { RosterMethod } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNotNull, ne, or, type SQL } from "drizzle-orm";
import {
  entries,
  registrationClearances as clearances,
  rosters,
  studentApplications as applications,
} from "../db";
import { recordRosterChange } from "../service/changes";
import type { Entry, Transaction } from "../service/types";
import type { FormActor } from "./access";
import { completeFor, formAt } from "./storage";

interface Verification {
  entry: Entry;
  userId: string;
  method: RosterMethod;
  applicationId?: string;
  managerApproval?: true;
}

export function matchesStudentApplication() {
  return and(
    eq(clearances.method, "student"),
    eq(clearances.applicationId, applications.id),
    eq(clearances.eventId, applications.eventId),
    eq(clearances.entryId, applications.entryId),
    eq(clearances.userId, applications.userId),
  );
}

export async function revokeClearance(db: Pick<Db, "delete">, eventId: string, userId: string) {
  await db
    .delete(clearances)
    .where(and(eq(clearances.eventId, eventId), eq(clearances.userId, userId)));
}

// 在查答卷之前核对归属，防止已答题或已在场的另一人绕过同一行的核验。
export async function checkClearance(tx: Transaction, verification: Verification) {
  const { entry, userId, managerApproval } = verification;
  if (entry.status === "claimed") return;
  const found = await tx
    .select()
    .from(clearances)
    .where(
      or(
        eq(clearances.entryId, entry.id),
        and(eq(clearances.eventId, entry.eventId), eq(clearances.userId, userId)),
      ),
    );
  if (found.some((item) => item.userId !== userId.toLowerCase() || item.eventId !== entry.eventId))
    throw new AppError("conflict", "这行名单已核验，请联系主办方核对");
  const [held] = found;
  if (held?.method === "student") {
    if (held.entryId !== entry.id)
      throw new AppError("conflict", "本场已有核对过的申请。如需更正，请先联系主办方撤销核对");
    if (managerApproval)
      throw new AppError("conflict", "这份申请已核对，请等本人完成报名。如需更正，请先撤销核对");
  }
  return held;
}

// 在名单事务内记住核验结果，不占用报名名额，也不把尚未入场的申请当作已认领。
export async function needsRegistration(
  tx: Transaction,
  verification: Verification,
  previous: typeof clearances.$inferSelect | undefined,
) {
  const { entry, userId, method, applicationId } = verification;
  const eventId = entry.eventId;
  const actor = { event_id: eventId, user_id: userId.toLowerCase() };
  if (await completeFor(tx, await formAt(tx, eventId), actor)) return false;
  if (entry.status === "claimed") return true;
  if (method === "student" && !applicationId)
    throw new AppError("conflict", "请等待主办方核验申请");
  // 本人改用核验码等方式重试，也不覆盖已核对的申请，否则原申请会重新变为待办。
  if (
    previous?.entryId === entry.id &&
    (previous.method === "student" || previous.method === method)
  )
    return true;
  await revokeClearance(tx, eventId, userId);
  await tx.insert(clearances).values({ eventId, userId, entryId: entry.id, method, applicationId });
  if (method === "student") await recordRosterChange(tx, eventId);
  return true;
}

export async function verifiedPrefill(tx: Transaction, actor: FormActor) {
  const [row] = await tx
    .select({
      prefill: entries.prefill,
      methods: rosters.methods,
      method: clearances.method,
    })
    .from(clearances)
    .innerJoin(entries, eq(entries.id, clearances.entryId))
    .innerJoin(rosters, eq(rosters.eventId, clearances.eventId))
    .leftJoin(applications, matchesStudentApplication())
    .where(
      and(
        eq(clearances.eventId, actor.event_id),
        eq(clearances.userId, actor.user_id),
        eq(entries.eventId, actor.event_id),
        eq(entries.status, "unclaimed"),
        or(ne(clearances.method, "student"), isNotNull(applications.id)),
      ),
    );
  return row?.methods.includes(row.method) ? row.prefill : undefined;
}

// 只有本人、原申请、相同名单行与本次填写的学号同时匹配，才可沿用人工确认。
export async function approvedStudent(tx: Transaction, userId: string, target: SQL) {
  const [approved] = await tx
    .select({ entry: entries, applicationId: applications.id })
    .from(clearances)
    .innerJoin(applications, matchesStudentApplication())
    .innerJoin(entries, eq(entries.id, clearances.entryId))
    .where(
      and(
        target,
        eq(entries.status, "unclaimed"),
        eq(clearances.userId, userId),
        eq(clearances.eventId, entries.eventId),
      ),
    );
  return approved;
}
