import type { Db } from "@jiaoji/db";
import type { RosterRuntime } from "./runtime";
import { AppError } from "@jiaoji/server";
import { accessLog, entries, rosters } from "../db";
import { and, eq } from "drizzle-orm";

/** 只有主办方和管理员能看和改名单 */
export async function manager(runtime: RosterRuntime, userId: string, eventId: string) {
  const { signups } = runtime;

  const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
  if (!standing) throw new AppError("not_found", "活动不存在");
  if (standing.role !== "organizer") throw new AppError("forbidden", "只有主办方能管理名单");
}

export const record = (
  runtime: RosterRuntime,
  eventId: string,
  actorId: string,
  action: string,
) => {
  const { db, clock } = runtime;
  return db.insert(accessLog).values({ eventId, actorId, action, createdAt: clock() });
};

export const settings = async (db: Pick<Db, "select">, eventId: string) => {
  return (await db.select().from(rosters).where(eq(rosters.eventId, eventId)))[0];
};

export const entryOf = async (runtime: RosterRuntime, eventId: string, entryId: string) => {
  const { db } = runtime;

  const [entry] = await db
    .select()
    .from(entries)
    .where(and(eq(entries.id, entryId), eq(entries.eventId, eventId)));
  if (!entry) throw new AppError("not_found", "名单里没有这一行");
  return entry;
};

export const claimedBy = async (db: Pick<Db, "select">, eventId: string, userId: string) => {
  return (
    await db
      .select()
      .from(entries)
      .where(and(eq(entries.eventId, eventId), eq(entries.claimedBy, userId)))
  )[0];
};

export async function eventByCode(runtime: RosterRuntime, code: string) {
  const { events } = runtime;

  const { event } = await events.brief({ invite_code: code });
  if (event?.status !== "published") throw new AppError("not_found", "邀请码无效");
  return event;
}
