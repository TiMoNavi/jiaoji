/** 入场状态、报名题复制、对账和清理。内部接口不返回原始名单、预填或答卷。 */
import type { Db } from "@jiaoji/db";
import { type InternalApi, type ROSTER_INTERNAL } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import {
  accessLog,
  claimReservations,
  entries,
  studentApplications,
  registrationAnswers,
  registrationForms,
  registrationClearances,
} from "./db";
import { cleanup, eraseEventDetails, type RosterAuthority } from "./service/retention";
import { reconciliation } from "./service/reconciliation";
import { copyToDraft } from "./forms/copy";
import { registrationComplete } from "./forms/storage";
import { beginRegistration, finishRegistration } from "./forms/eligibility";
import { enrollment } from "./service/readiness";

export function createRosterApi(
  db: Db,
  authority?: RosterAuthority,
): InternalApi<typeof ROSTER_INTERNAL> {
  return {
    beginRegistration: (input) => beginRegistration(db, input),
    finishRegistration: (input) => finishRegistration(db, input),
    enrollment: ({ event_id }) => enrollment(db, event_id),
    registrationComplete: async ({ event_id, user_id }) => ({
      complete: await registrationComplete(db, event_id, user_id),
    }),
    copyRegistrationForm: (input) => copyToDraft(db, authority, input),
    reconciliation: (input) => reconciliation(db, authority, input),
    cleanup: (input) => cleanup(db, authority, input),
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
  await eraseEventDetails(db, eventId);
  await db.delete(registrationForms).where(eq(registrationForms.eventId, eventId));
}
