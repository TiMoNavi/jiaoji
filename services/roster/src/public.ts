/** 仅返回汇总和入场配置状态。账号注销和活动删除时清掉本服务的数据。 */
import type { Db } from "@jiaoji/db";
import { type InternalApi, type ROSTER_INTERNAL } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { accessLog, claimReservations, entries, rosters, studentApplications } from "./db";
import { enrollment } from "./service/readiness";

export function createRosterApi(db: Db): InternalApi<typeof ROSTER_INTERNAL> {
  return {
    enrollment: ({ event_id }) => enrollment(db, event_id),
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
  await db.delete(studentApplications).where(eq(studentApplications.userId, userId));
  await db.delete(claimReservations).where(eq(claimReservations.userId, userId));
  await db.delete(entries).where(eq(entries.claimedBy, userId));
  await db.delete(accessLog).where(eq(accessLog.actorId, userId));
}

export async function removeEventRoster(db: Pick<Db, "delete">, eventId: string) {
  await db.delete(entries).where(eq(entries.eventId, eventId));
  await db.delete(rosters).where(eq(rosters.eventId, eventId));
  await db.delete(accessLog).where(eq(accessLog.eventId, eventId));
}
