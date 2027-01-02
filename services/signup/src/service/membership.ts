import type { Transaction } from "./types";
import type { SignupRuntime } from "./runtime";
import { countsOf, memberRow, present } from "./members";
import { ended, gate, standingRow } from "./access";
import { eventMembers } from "../db";
import { and, arrayContains, eq, inArray, or } from "drizzle-orm";
import { closedEntrances, type EventRole } from "@jiaoji/schema";
import { eventRoleOf, memberCan } from "@jiaoji/policy";

export async function membership(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
  tx?: Transaction,
) {
  const row = await memberRow(tx ?? runtime.db, eventId, userId, tx !== undefined);
  if (!row) return null;
  const member = present(row);
  // 仅同进程的答卷与通知需要这两项，不随普通名册或跨进程数据返回。
  return {
    ...member,
    ...(row.firstDecisionVersion !== null && { first_decision_version: row.firstDecisionVersion }),
    ...(row.state === "left" && row.hasJoined && !row.joinedAt && { has_joined: true }),
  };
}

export async function memberships(runtime: SignupRuntime, userId: string) {
  const { db } = runtime;

  const rows = await db.select().from(eventMembers).where(eq(eventMembers.userId, userId));
  return rows.map(present);
}

export async function roles(runtime: SignupRuntime, eventId: string, ids: string[]) {
  const { db } = runtime;

  if (!ids.length) return [];
  const rows = await db
    .select({ id: eventMembers.userId, role: eventMembers.role })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), inArray(eventMembers.userId, ids)));
  return rows.map((row) => ({ id: row.id, role: row.role as EventRole }));
}

export async function counts(runtime: SignupRuntime, eventIds: string[], tx?: Transaction) {
  const counts = await countsOf(tx ?? runtime.db, eventIds);
  return [...counts].map(([event_id, count]) => ({ event_id, ...count }));
}

export async function organizers(runtime: SignupRuntime, eventId: string, tx?: Transaction) {
  const db = tx ?? runtime.db;

  const rows = await db
    .select({ userId: eventMembers.userId })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.role, "organizer")));
  return rows.map((row) => row.userId);
}

export async function managers({ db }: SignupRuntime, eventId: string) {
  const rows = await db
    .select({ id: eventMembers.userId })
    .from(eventMembers)
    .where(
      and(
        eq(eventMembers.eventId, eventId),
        eq(eventMembers.state, "active"),
        or(eq(eventMembers.role, "organizer"), arrayContains(eventMembers.duties, ["admin"])),
      ),
    );
  // 一场一人一行，兼任管理员的创建者也只返回一次。
  return rows.map((row) => row.id);
}

export async function found(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
  tx?: Transaction,
) {
  const db = tx ?? runtime.db;
  const { clock } = runtime;

  await db
    .insert(eventMembers)
    .values({
      eventId,
      userId,
      role: "organizer",
      state: "active",
      hasJoined: true,
      joinedAt: clock(),
    })
    .onConflictDoNothing();
}

export async function drop(runtime: SignupRuntime, eventId: string, tx?: Transaction) {
  const db = tx ?? runtime.db;

  await db.delete(eventMembers).where(eq(eventMembers.eventId, eventId));
}

export async function sharedEvent(
  runtime: SignupRuntime,
  a: string,
  b: string,
): Promise<string | null> {
  const { db } = runtime;

  const mine = await db
    .select({ id: eventMembers.eventId })
    .from(eventMembers)
    .where(and(eq(eventMembers.userId, a), eq(eventMembers.state, "active")));
  if (!mine.length) return null;
  const hits = await db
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
    );
  if (!hits.length) return null;
  const event_ids = hits.map((row) => row.id);
  const { events } = await runtime.events.gates({ event_ids });
  return (
    events.find((event) => event.status === "published" && event_ids.includes(event.id))?.id ?? null
  );
}

export async function role(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
): Promise<EventRole | null> {
  const row = await standingRow(runtime, eventId, userId);
  if (!row) return null;
  return row.role === "organizer" ? "organizer" : eventRoleOf(row);
}

export async function standing(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
  verifyEvent = false,
  tx?: Transaction,
) {
  const selected = tx
    ? await runtime.events.lockedGate(tx, eventId)
    : verifyEvent
      ? await gate(runtime, eventId)
      : undefined;
  if (verifyEvent && (selected?.id !== eventId || selected.status !== "published")) return null;
  const row =
    verifyEvent || tx
      ? await memberRow(tx ?? runtime.db, eventId, userId)
      : await standingRow(runtime, eventId, userId);
  if (!row || (verifyEvent && row.state !== "active")) return null;
  if (
    tx &&
    row.role !== "organizer" &&
    (row.state !== "active" || selected?.status !== "published")
  )
    return null;
  const event = verifyEvent &&
    selected && {
      id: selected.id,
      ended: ended(selected, runtime.clock()),
      ...closedEntrances(selected.entrances),
      admission_id: row.admissionId,
    };
  return {
    ...(event ? { event } : {}),
    role: eventRoleOf(row),
    participant: row.role === "member",
    onsite: memberCan(row, "onsite"),
  };
}

export async function roster(runtime: SignupRuntime, eventId: string, tx?: Transaction) {
  const selection = (tx ?? runtime.db)
    .select({
      id: eventMembers.userId,
      role: eventMembers.role,
      admission_id: eventMembers.admissionId,
      joined_at: eventMembers.joinedAt,
    })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
  // 同场写入已取得场次锁。注销清理也须等到这批名额和回执提交后才能删除入场记录。
  const rows = await (tx ? selection.for("share") : selection);
  return rows.map((row) => ({
    ...row,
    role: row.role as EventRole,
    joined_at: row.joined_at?.toISOString() ?? null,
  }));
}
