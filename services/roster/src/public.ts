/** 入场状态与报名题复制。内部接口不返回原始名单、预填或答卷。 */
import type { Db } from "@jiaoji/db";
import { type InternalApi, type ROSTER_INTERNAL } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import {
  accessLog,
  claimReservations,
  entries,
  rosters,
  studentApplications,
  registrationAnswers,
  registrationForms,
  registrationClearances,
  registrationChecks,
} from "./db";
import { copyToDraft, type CopyAuthority } from "./forms/copy";
import { registrationComplete } from "./forms/storage";
import { beginRegistration, finishRegistration } from "./forms/eligibility";
import { enrollment } from "./service/readiness";

export function createRosterApi(
  db: Db,
  authority?: CopyAuthority,
): InternalApi<typeof ROSTER_INTERNAL> {
  return {
    beginRegistration: (input) => beginRegistration(db, input),
    finishRegistration: (input) => finishRegistration(db, input),
    enrollment: ({ event_id }) => enrollment(db, event_id),
    registrationComplete: async ({ event_id, user_id }) => ({
      complete: await registrationComplete(db, event_id, user_id),
    }),
    copyRegistrationForm: (input) => copyToDraft(db, authority, input),
    async summary({ event_id }) {
      const rows = await db
        .select({ status: entries.status })
        .from(entries)
        .where(eq(entries.eventId, event_id));
      return { total: rows.length, claimed: rows.filter((row) => row.status === "claimed").length };
    },
  };
}

export async function eraseRosterUser(db: Pick<Db, "delete">, userId: string) {
  await db.delete(registrationAnswers).where(eq(registrationAnswers.userId, userId));
  await db.delete(registrationClearances).where(eq(registrationClearances.userId, userId));
  await db.delete(studentApplications).where(eq(studentApplications.userId, userId));
  await db.delete(claimReservations).where(eq(claimReservations.userId, userId));
  await db.delete(entries).where(eq(entries.claimedBy, userId));
  await db.delete(accessLog).where(eq(accessLog.actorId, userId));
}

export async function removeEventRoster(db: Pick<Db, "delete">, eventId: string) {
  await db.delete(registrationChecks).where(eq(registrationChecks.eventId, eventId));
  await db.delete(registrationAnswers).where(eq(registrationAnswers.eventId, eventId));
  await db.delete(registrationForms).where(eq(registrationForms.eventId, eventId));
  await db.delete(entries).where(eq(entries.eventId, eventId));
  await db.delete(rosters).where(eq(rosters.eventId, eventId));
  await db.delete(accessLog).where(eq(accessLog.eventId, eventId));
}
