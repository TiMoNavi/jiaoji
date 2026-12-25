/** 账号注销和活动删除时清掉本服务的数据。 */
import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { accessLog, entries, rosters } from "./db";

export async function eraseRosterUser(db: Pick<Db, "delete">, userId: string) {
  await db.delete(entries).where(eq(entries.claimedBy, userId));
  await db.delete(accessLog).where(eq(accessLog.actorId, userId));
}

export async function removeEventRoster(db: Pick<Db, "delete">, eventId: string) {
  await db.delete(entries).where(eq(entries.eventId, eventId));
  await db.delete(rosters).where(eq(rosters.eventId, eventId));
  await db.delete(accessLog).where(eq(accessLog.eventId, eventId));
}
