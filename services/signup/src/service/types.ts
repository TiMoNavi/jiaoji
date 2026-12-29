import type { Db } from "@jiaoji/db";
import type { eventMembers } from "../db";
import type { EVENT_INTERNAL, EventGate, InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type MemberRow = typeof eventMembers.$inferSelect;

export type SignupEvents = Pick<InternalApi<typeof EVENT_INTERNAL>, "gates"> & {
  lockedGate(tx: Transaction, eventId: string, code?: string): Promise<EventGate>;
};
export type SignupPublications = Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;
export interface SignupRosters {
  eligibleUsers(tx: Transaction, eventId: string, userIds: string[]): Promise<string[]>;
}
