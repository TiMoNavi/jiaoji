import type { Db } from "@jiaoji/db";
import type { events } from "../db";
import type {
  ACTIVITY_INTERNAL,
  EventGate,
  ExpectedRegistration,
  RecapFacts,
  RecapWindow,
  InternalApi,
  ROSTER_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type EventRow = typeof events.$inferSelect;

type InTransaction<Fn> = Fn extends (input: infer Input) => infer Output
  ? (input: Input, tx?: Transaction) => Output
  : never;
type SignupApi = InternalApi<typeof SIGNUP_INTERNAL>;

/** 成员写入、名单核对与活动处于同一事务，不把事务句柄暴露给 HTTP。 */
export type EventSignups = Pick<
  InternalApi<typeof SIGNUP_INTERNAL>,
  "memberships" | "roles" | "organizers" | "admitPending"
> & {
  fillWaitlist?: (tx: Transaction, gate: EventGate, opening?: boolean) => Promise<void>;
  noticeMembers?: (
    tx: Transaction,
    eventId: string,
    includeApplicants: boolean,
  ) => Promise<string[]>;
} & { [K in "membership" | "counts" | "found" | "drop"]: InTransaction<SignupApi[K]> };

export type EventRosters = {
  verifyRegistration?: (
    tx: Transaction,
    eventId: string,
    expected: ExpectedRegistration,
  ) => Promise<void>;
  enrollment: InTransaction<InternalApi<typeof ROSTER_INTERNAL>["enrollment"]>;
} & Partial<Pick<InternalApi<typeof ROSTER_INTERNAL>, "copyRegistrationForm">>;
export type EventActivities = Pick<
  InternalApi<typeof ACTIVITY_INTERNAL>,
  "applyPreset" | "presetStatus" | "copyConfiguration"
> & {
  removeWidget?: (tx: Transaction, eventId: string, instanceId: string) => Promise<string[]>;
  recapFacts?: (tx: Transaction, event: RecapWindow) => Promise<RecapFacts>;
};
export type Counts = { active: number; pending: number; waitlisted?: number };
