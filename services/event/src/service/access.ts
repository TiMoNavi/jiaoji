import type { EventSignups, Transaction } from "./types";
import { events } from "../db";
import { eq } from "drizzle-orm";
import { lockEvent } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { memberCan, type EventPermission } from "@jiaoji/policy";
import { memberOf } from "./members";

export const notFound = () => new AppError("not_found", "活动不存在");

export function requireEditable(row: { status: string }) {
  if (row.status === "cancelled")
    throw new AppError("conflict", "活动已取消，不能再修改。你可以导出名单或复制成新活动");
}

/**
 * 只有能管理的人拿得到活动本身，对其他人一律当作不存在；own 类操作对管理员说明原因。
 * 敏感写入传入场次事务，避免在权限变化后使用锁外身份。
 */
export async function requireManager(
  signups: EventSignups,
  userId: string,
  eventId: string,
  permission: EventPermission = "manage",
  tx?: Transaction,
) {
  const member = await memberOf(signups, eventId, userId, tx);
  if (!memberCan(member, "manage")) throw notFound();
  if (!memberCan(member, permission)) throw new AppError("forbidden", "只有创建者能做这个操作");
}

export async function lockedRow(tx: Transaction, eventId: string) {
  // 统一先锁场次，再锁活动行。报名、审批、名单和活动设置遵守同一顺序。
  await lockEvent(tx, eventId);
  const [row] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
  if (!row) throw notFound();
  return row;
}
