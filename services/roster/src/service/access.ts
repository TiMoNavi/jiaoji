import type { Db } from "@jiaoji/db";
import type { InitialSetup } from "@jiaoji/schema";
import type { Transaction } from "./types";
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
export async function requireManager(
  signups: Permissions,
  userId: string,
  eventId: string,
  tx?: Transaction,
) {
  const { standing } = await signups.standing({ event_id: eventId, user_id: userId }, tx);
  if (!standing) throw new AppError("not_found", "活动不存在");
  if (standing.role !== "organizer") throw new AppError("forbidden", "只有主办方能管理名单");
}

type LockedRuntime = {
  events: Pick<RosterRuntime["events"], "lockedBrief">;
  signups: Pick<RosterRuntime["signups"], "standing" | "membership">;
  clock: () => Date;
};

type Management = {
  eventId: string;
  userId: string;
  readOnly?: true;
  initial?: InitialSetup;
};

// standing 把管理员也列为主办方。首写、回执和取消后的记录只认原始创建者身份。
export async function isCreator(
  signups: Pick<RosterRuntime["signups"], "membership">,
  tx: Transaction,
  eventId: string,
  userId: string,
) {
  const { member } = await signups.membership({ event_id: eventId, user_id: userId }, tx);
  return (
    member?.event_id.toLowerCase() === eventId.toLowerCase() &&
    member.state === "active" &&
    member.role === "organizer"
  );
}

export async function lockedManager(
  runtime: LockedRuntime,
  tx: Transaction,
  { eventId, userId, readOnly, initial }: Management,
) {
  const event = initial
    ? await runtime.events.lockedBrief(tx, eventId, undefined, { ...initial, user_id: userId })
    : await runtime.events.lockedBrief(tx, eventId);
  if (event.id.toLowerCase() !== eventId.toLowerCase())
    throw new AppError("not_found", "找不到对应活动，请刷新");
  await requireManager(runtime.signups, userId, eventId, tx);
  if (event.status === "cancelled" && !readOnly)
    throw new AppError("conflict", "活动已取消，不能再改名单或报名资料");
  if (initial || event.status === "cancelled") {
    if (
      !(await isCreator(runtime.signups, tx, eventId, userId)) ||
      (initial && initial.expected_user_id.toLowerCase() !== userId.toLowerCase())
    )
      throw new AppError("forbidden", "请使用创建活动时的账号再试");
  }
  assertRetained(availableUntil(event), runtime.clock());
  return event;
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
