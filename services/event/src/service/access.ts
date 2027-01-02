import type { EventRuntime } from "./runtime";
import type { EventRow, EventSignups, Transaction } from "./types";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { present } from "./presentation";
import { AppError } from "@jiaoji/server";
import { memberCan, type EventPermission } from "@jiaoji/policy";
import { memberOf } from "./members";

/** 建好活动后请报名服务记下创建者；记不上就把活动删掉，不留没人能管的活动 */
export async function found(runtime: EventRuntime, row: EventRow, userId: string) {
  const { signups, db } = runtime;

  try {
    await signups.found({ event_id: row.id, user_id: userId });
  } catch (error) {
    await db.delete(events).where(eq(events.id, row.id));
    throw error;
  }
  return present(signups, row, userId);
}

export const notFound = () => new AppError("not_found", "活动不存在");

/**
 * 只有能管理的人拿得到活动本身，对其他人一律当作不存在；own 类操作对管理员说明原因。
 * 身份归报名服务，同样在事务之前问。
 */
export async function requireManager(
  signups: EventSignups,
  userId: string,
  eventId: string,
  permission: EventPermission = "manage",
) {
  const member = await memberOf(signups, eventId, userId);
  if (!memberCan(member, "manage")) throw notFound();
  if (!memberCan(member, permission)) throw new AppError("forbidden", "只有创建者能做这个操作");
}

export async function lockedRow(tx: Transaction, eventId: string) {
  const [row] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
  if (!row) throw notFound();
  return row;
}
