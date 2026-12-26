import type { SignupRuntime } from "./runtime";
import type { EventGate, EventRole, Membership } from "@jiaoji/schema";
import { eventMembers } from "../db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { gate } from "./access";
import { AppError } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";
import type { MemberRow, Transaction } from "./types";

// 画像服务连不上时名单照常返回，只是不标“有画像”
export const publishedAmong = (runtime: SignupRuntime, ids: string[]) => {
  const { publications } = runtime;
  return publications.publishedUserIds({ ids }).then(
    (result) => new Set(result.ids),
    (error: unknown) => {
      console.warn("画像服务不可用", error);
      return new Set<string>();
    },
  );
};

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

/** 创建者在任何时候都算；其他人要已入场，且活动已发布 */
export async function standingRow(runtime: SignupRuntime, eventId: string, userId: string) {
  const { db } = runtime;

  const row = await memberRow(db, eventId, userId);
  if (row?.role === "organizer") return row;
  if (row?.state !== "active") return null;
  return (await gate(runtime, eventId))?.status === "published" ? row : null;
}

export async function activeIds(runtime: SignupRuntime, eventId: string) {
  const { db } = runtime;

  const rows = await db
    .select({ userId: eventMembers.userId })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
  return rows.map((row) => row.userId);
}

export const notFound = () => new AppError("not_found", "活动不存在");

export async function memberRow(tx: Db | Transaction, eventId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
  return row;
}

export async function countsOf(tx: Db | Transaction, eventIds: string[]) {
  const result = new Map<string, { active: number; pending: number }>();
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
    result.set(row.eventId, entry);
  }
  return result;
}

export const activeCount = async (tx: Db | Transaction, eventId: string) =>
  (await countsOf(tx, [eventId])).get(eventId)?.active ?? 0;

export const present = (row: MemberRow): Membership => ({
  event_id: row.eventId,
  role: row.role as EventRole,
  duties: row.duties,
  state: row.state,
  joined_at: row.joinedAt?.toISOString() ?? null,
});
