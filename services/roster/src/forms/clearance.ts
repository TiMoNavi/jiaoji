import type { Db } from "@jiaoji/db";
import type { RosterMethod } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, type SQL } from "drizzle-orm";
import {
  entries,
  registrationClearances as clearances,
  rosters,
  studentApplications as applications,
} from "../db";
import { assertAvailable } from "../service/reservations";
import type { Entry, Transaction } from "../service/types";
import type { FormActor } from "./access";
import { completeFor, formAt } from "./storage";

interface Verification {
  entry: Entry;
  userId: string;
  method: RosterMethod;
  applicationId?: string;
  now: Date;
}

export async function revokeClearance(db: Pick<Db, "delete">, eventId: string, userId: string) {
  await db
    .delete(clearances)
    .where(and(eq(clearances.eventId, eventId), eq(clearances.userId, userId)));
}

// 在名单事务内记住核验结果，不占用报名名额，也不把尚未入场的申请当作已认领。
export async function needsRegistration(tx: Transaction, verification: Verification) {
  const { entry, userId, method, applicationId, now } = verification;
  const eventId = entry.eventId;
  const actor = { event_id: eventId, user_id: userId.toLowerCase() };
  if (await completeFor(tx, await formAt(tx, eventId), actor)) return false;
  if (entry.status === "claimed") return true;
  if (method === "student" && !applicationId)
    throw new AppError("conflict", "请等待主办方核验申请");
  await assertAvailable(tx, eventId, now, { entryId: entry.id, userId });
  const [held] = await tx
    .select({ userId: clearances.userId })
    .from(clearances)
    .where(eq(clearances.entryId, entry.id));
  if (held && held.userId !== actor.user_id)
    throw new AppError("conflict", "这行名单已核验，请联系主办方核对");
  await revokeClearance(tx, eventId, userId);
  await tx.insert(clearances).values({ eventId, userId, entryId: entry.id, method, applicationId });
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
    .where(
      and(
        eq(clearances.eventId, actor.event_id),
        eq(clearances.userId, actor.user_id),
        eq(entries.eventId, actor.event_id),
        eq(entries.status, "unclaimed"),
      ),
    );
  return row?.methods.includes(row.method) ? row.prefill : undefined;
}

// 只有本人、原申请、相同名单行与本次填写的学号同时匹配，才可沿用人工确认。
export async function approvedStudent(tx: Transaction, userId: string, target: SQL) {
  const [approved] = await tx
    .select({ entry: entries, applicationId: applications.id })
    .from(clearances)
    .innerJoin(applications, eq(applications.id, clearances.applicationId))
    .innerJoin(entries, eq(entries.id, clearances.entryId))
    .where(
      and(
        target,
        eq(entries.status, "unclaimed"),
        eq(clearances.method, "student"),
        eq(clearances.userId, userId),
        eq(clearances.eventId, entries.eventId),
        eq(applications.userId, userId),
        eq(applications.eventId, entries.eventId),
        eq(applications.entryId, entries.id),
      ),
    );
  return approved;
}
