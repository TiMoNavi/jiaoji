import type { Db } from "@jiaoji/db";
import type { events } from "../db";
import type { InternalApi, ROSTER_INTERNAL, SIGNUP_INTERNAL } from "@jiaoji/schema";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type EventRow = typeof events.$inferSelect;

/** 成员记录归 signup 服务 */
export type EventSignups = Pick<
  InternalApi<typeof SIGNUP_INTERNAL>,
  | "membership"
  | "memberships"
  | "roles"
  | "counts"
  | "organizers"
  | "found"
  | "drop"
  | "admitPending"
>;

export type EventRosters = Pick<InternalApi<typeof ROSTER_INTERNAL>, "enrollment">;
export type Counts = { active: number; pending: number };
