import type { Db } from "@jiaoji/db";
import type { RosterRuntime } from "./runtime";
import { AppError } from "@jiaoji/server";
import { accessLog, entries, rosters } from "../db";
import { and, eq } from "drizzle-orm";
import { assertRetained, availableUntil, checkRetention } from "./retention";

type Permissions = Pick<RosterRuntime["signups"], "standing">;
type ManagerRuntime = {
  events: Pick<RosterRuntime["events"], "brief">;
  signups: Permissions;
  clock: () => Date;
};

/** 只有主办方和管理员能看和改名单 */
export async function requireManager(signups: Permissions, userId: string, eventId: string) {
  const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
  if (!standing) throw new AppError("not_found", "活动不存在");
  if (standing.role !== "organizer") throw new AppError("forbidden", "只有主办方能管理名单");
}

export async function manager(runtime: ManagerRuntime, userId: string, eventId: string) {
  await requireManager(runtime.signups, userId, eventId);
  return checkRetention(runtime.events, eventId, runtime.clock);
}

export function record(
  db: Pick<Db, "insert">,
  eventId: string,
  actorId: string,
  action: string,
  createdAt: Date,
) {
  return db.insert(accessLog).values({ eventId, actorId, action, createdAt });
}

export const settings = async (db: Pick<Db, "select">, eventId: string) => {
  return (await db.select().from(rosters).where(eq(rosters.eventId, eventId)))[0];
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

  const { event } = await events.brief({ invite_code: code, admission: true });
  if (event?.status !== "published") throw new AppError("not_found", "邀请码无效");
  assertRetained(availableUntil(event), runtime.clock());
  return event;
}
