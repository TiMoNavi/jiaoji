/** 入场状态、报名题复制、对账和清理。内部接口不返回原始名单、预填或答卷。 */
import type { Db } from "@jiaoji/db";
import { type InternalApi, type ROSTER_INTERNAL } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import {
  entries,
  rosterTotals,
  studentApplications,
  registrationAnswers,
  registrationForms,
  registrationClearances,
} from "./db";
import {
  cleanup,
  eraseEventDetails,
  rosterSummary,
  type RosterAuthority,
} from "./service/retention";
import { reconciliation } from "./service/reconciliation";
import { copyToDraft } from "./forms/copy";
import { registrationComplete } from "./forms/storage";
import type { Transaction } from "./service/types";
export { eligibleUsers } from "./forms/eligibility";
export { revokeClearance } from "./forms/clearance";
export { createRosterService } from "./service";
import { enrollment } from "./service/readiness";
import { eraseClaimsAndLogs, verifyRegistration } from "./service/registration-proof";
export { verifyRegistration };

export function createRosterApi(
  db: Db,
  authority?: RosterAuthority,
): InternalApi<typeof ROSTER_INTERNAL> & { verifyRegistration: typeof verifyRegistration } {
  return {
    verifyRegistration,
    enrollment: ({ event_id }, tx?: Transaction) => enrollment(tx ?? db, event_id),
    registrationComplete: async ({ event_id, user_id }) => ({
      complete: await registrationComplete(db, event_id, user_id),
    }),
    copyRegistrationForm: (input) => copyToDraft(db, authority, input),
    reconciliation: (input) => reconciliation(db, authority, input),
    cleanup: (input) => cleanup(db, authority, input),
    summary: ({ event_id }) => rosterSummary(db, event_id),
  };
}

export async function eraseRosterUser(db: Pick<Db, "delete" | "update">, userId: string) {
  await db.delete(registrationAnswers).where(eq(registrationAnswers.userId, userId));
  await db.delete(registrationClearances).where(eq(registrationClearances.userId, userId));
  await db.delete(studentApplications).where(eq(studentApplications.userId, userId));
  await db
    .update(entries)
    .set({ legacyAdmissionUserId: null })
    .where(eq(entries.legacyAdmissionUserId, userId));
  await eraseClaimsAndLogs(db, userId);
}

export async function removeEventRoster(db: Pick<Db, "delete">, eventId: string) {
  await eraseEventDetails(db, eventId);
  await db.delete(rosterTotals).where(eq(rosterTotals.eventId, eventId));
  await db.delete(registrationForms).where(eq(registrationForms.eventId, eventId));
}
