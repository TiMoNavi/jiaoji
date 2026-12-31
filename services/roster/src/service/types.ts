import type { Db } from "@jiaoji/db";
import type { entries } from "../db";
import type {
  EVENT_INTERNAL,
  InitialSetup,
  RosterEvent,
  IDENTITY_INTERNAL,
  InternalApi,
  ONBOARDING_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import type { RateLimiter } from "@jiaoji/service-kit";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type Entry = typeof entries.$inferSelect;

export type Duty = "staff" | "judge" | "guest";

type SignupApi = InternalApi<typeof SIGNUP_INTERNAL>;
export type LocalSignups = Pick<SignupApi, "memberships"> & {
  [K in "admit" | "membership" | "standing" | "roster"]: (
    input: Parameters<SignupApi[K]>[0],
    tx?: Transaction,
  ) => ReturnType<SignupApi[K]>;
} & {
  recheckAfterAnswers(tx: Transaction, eventId: string): Promise<void>;
};

export interface RosterDeps {
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "brief" | "gates"> & {
    lockedBrief(
      tx: Transaction,
      eventId: string,
      code?: string,
      initial?: InitialSetup & { user_id: string },
    ): Promise<RosterEvent>;
  };
  signups: Omit<LocalSignups, "roster">;
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "digest" | "verified" | "cards">;
  onboarding: InternalApi<typeof ONBOARDING_INTERNAL>;
  /** 凭学号、核验码、链接认领的次数限制 */
  attempts: RateLimiter;
  clock?: () => Date;
}
