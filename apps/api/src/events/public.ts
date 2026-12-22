/** event 对其他模块开放的读接口（13 第 4 节）。其他模块不直接查它的表。 */
import { eventMembers, type Db } from "@jiaoji/db";
import { and, eq, inArray } from "drizzle-orm";

export function createMembershipReader(db: Pick<Db, "select">) {
  return {
    /** 两个人都已入场的一场活动；没有则 null */
    async sharedEvent(a: string, b: string): Promise<string | null> {
      const mine = await db
        .select({ id: eventMembers.eventId })
        .from(eventMembers)
        .where(and(eq(eventMembers.userId, a), eq(eventMembers.state, "active")));
      if (!mine.length) return null;
      const [hit] = await db
        .select({ id: eventMembers.eventId })
        .from(eventMembers)
        .where(
          and(
            eq(eventMembers.userId, b),
            eq(eventMembers.state, "active"),
            inArray(
              eventMembers.eventId,
              mine.map((row) => row.id),
            ),
          ),
        )
        .limit(1);
      return hit?.id ?? null;
    },
    /** 一场活动里已入场的人 */
    async activeMemberIds(eventId: string): Promise<string[]> {
      const rows = await db
        .select({ userId: eventMembers.userId })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
      return rows.map((row) => row.userId);
    },
  };
}
