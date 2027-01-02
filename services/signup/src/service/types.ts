import type { Db } from "@jiaoji/db";
import type { eventMembers } from "../db";
import type {
  EVENT_INTERNAL,
  InternalApi,
  PROFILE_INTERNAL,
  ROSTER_INTERNAL,
} from "@jiaoji/schema";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type MemberRow = typeof eventMembers.$inferSelect;

export type SignupEvents = Pick<
  InternalApi<typeof EVENT_INTERNAL>,
  "gates" | "beginJoin" | "finishJoin"
>;

export type SignupPublications = Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;

export type SignupRosters = Pick<
  InternalApi<typeof ROSTER_INTERNAL>,
  "beginRegistration" | "finishRegistration"
>;
