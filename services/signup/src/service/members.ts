import type { SignupRuntime } from "./runtime";
import type { EventGate, EventRole, Membership } from "@jiaoji/schema";
import { eventMembers } from "../db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { AppError } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";
import type { MemberRow, Transaction } from "./types";

/** 我是有效成员或主办方的已发布活动，最近创建的在前 */
export async function memberEvents(runtime: SignupRuntime, userId: string): Promise<EventGate[]> {
  const { db, events } = runtime;

  const rows = await db.select().from(eventMembers).where(eq(eventMembers.userId, userId));
  const ids = rows
    .filter((row) => row.state === "active" || row.role === "organizer")
    .map((row) => row.eventId);
  if (!ids.length) return [];
  const found = (await events.gates({ event_ids: ids })).events;
  return found
    .filter((event) => event.status === "published")
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function activeIds(runtime: SignupRuntime, eventId: string) {
  const { db } = runtime;
  const [event] = (await runtime.events.gates({ event_ids: [eventId] })).events;
  if (event?.id !== eventId.toLowerCase() || event.status !== "published") return [];

  const rows = await db
    .select({ userId: eventMembers.userId })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
  return rows.map((row) => row.userId);
}

/** 管理列表与批量放行使用同一顺序，旧数据里的相同提交时间也能稳定排序。 */
export const applicationOrder = [asc(eventMembers.createdAt), asc(eventMembers.userId)];

export const notFound = () => new AppError("not_found", "活动不存在");

export async function memberRow(
  tx: Db | Transaction,
  eventId: string,
  userId: string,
  lock = false,
) {
  const selection = tx
    .select()
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
  // 与删除本行互斥，确保当次入场资格能保留到调用方的操作提交。
  const [row] = await (lock ? selection.for("share") : selection);
  return row;
}

export async function countsOf(tx: Db | Transaction, eventIds: string[]) {
  const result = new Map<string, { active: number; pending: number; waitlisted?: number }>();
  if (eventIds.length === 0) return result;
  const rows = await tx
    .select({
      eventId: eventMembers.eventId,
      state: eventMembers.state,
      total: sql<number>`count(*)::int`,
    })
    .from(eventMembers)
    .where(and(inArray(eventMembers.eventId, eventIds), eq(eventMembers.role, "member")))
    .groupBy(eventMembers.eventId, eventMembers.state);
  for (const row of rows) {
    const entry = result.get(row.eventId) ?? { active: 0, pending: 0 };
    if (row.state === "active") entry.active = row.total;
    if (row.state === "pending") entry.pending = row.total;
    if (row.state === "waitlisted") entry.waitlisted = row.total;
    result.set(row.eventId, entry);
  }
  return result;
}

export const activeCount = async (tx: Db | Transaction, eventId: string) =>
  (await countsOf(tx, [eventId])).get(eventId.toLowerCase())?.active ?? 0;

export function visibleJoinedAt(row: MemberRow) {
  if (row.state === "pending" || row.state === "waitlisted") return null;
  return row.joinedAt?.toISOString() ?? null;
}

export const present = (row: MemberRow): Membership => ({
  event_id: row.eventId,
  role: row.role as EventRole,
  duties: row.duties,
  state: row.state,
  joined_at: visibleJoinedAt(row),
});
