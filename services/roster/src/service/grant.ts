import type { RosterRuntime } from "./runtime";
import type { Duty, Entry } from "./types";
import { entries } from "../db";
import { and, eq, ne } from "drizzle-orm";

/** 把这一行记到账号名下并入场。可靠程度决定能带哪些角色 */
export async function grant(runtime: RosterRuntime, entry: Entry, userId: string, duties: Duty[]) {
  const { db, clock, signups } = runtime;

  const [updated] = await db
    .update(entries)
    .set({ status: "claimed", claimedBy: userId, claimedAt: clock() })
    .where(and(eq(entries.id, entry.id), ne(entries.status, "claimed")))
    .returning();
  if (!updated) return false;
  try {
    await signups.admit({ event_id: entry.eventId, user_id: userId, duties });
  } catch (error) {
    await db
      .update(entries)
      .set({ status: entry.status, claimedBy: entry.claimedBy, claimedAt: entry.claimedAt })
      .where(eq(entries.id, entry.id));
    throw error;
  }
  return true;
}
