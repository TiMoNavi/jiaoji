import type { entries } from "../db";
import type {
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  InternalApi,
  ONBOARDING_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import type { RateLimiter } from "@jiaoji/service-kit";

export type Entry = typeof entries.$inferSelect;

export type Duty = "staff" | "judge" | "guest";

export interface RosterDeps {
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "brief">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "admit" | "standing">;
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "digest" | "verified" | "cards">;
  onboarding: InternalApi<typeof ONBOARDING_INTERNAL>;
  /** 凭学号、核验码、链接认领的次数限制 */
  attempts: RateLimiter;
  clock?: () => Date;
}
