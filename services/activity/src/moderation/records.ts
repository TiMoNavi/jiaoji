import type { Db } from "@jiaoji/db";
import type { ContentReport, ContentReportQuery } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { contentReports as reports } from "../db";
import type { ActivityRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import { lockEvent } from "../service/store";
import { membersOf } from "../service/states";
import { publishedEvent, requirePublished } from "../service/permissions";

export type Moderation = Pick<ActivityRuntime, "db" | "clock" | "events" | "signups">;
export type RecordRow = typeof reports.$inferSelect;
export type Reader = Pick<Db, "select"> | Transaction;
export type Access = { eventId: string; userId: string; manager: boolean; admissionId: string };

export const missing = () => new AppError("not_found", "没有这条举报或对应内容");
export const denied = () => new AppError("forbidden", "只有本场管理者可以处理举报");
export const conflict = () => new AppError("conflict", "这条举报的状态已变化，请刷新后再查看");

export async function authorize(runtime: Moderation, event: string, user: string): Promise<Access> {
  const eventId = event.toLowerCase();
  const userId = user.toLowerCase();
  await publishedEvent(runtime, eventId);
  const { standing } = await runtime.signups.standing({
    event_id: eventId,
    user_id: userId,
    verify_event: true,
  });
  if (!standing || (standing.event && standing.event.id !== eventId))
    throw new AppError("forbidden", "请先加入本场活动");
  const admissionId =
    standing.event?.admission_id ?? (await membersOf(runtime, eventId)).admissions.get(userId);
  if (!admissionId) throw missing();
  return { eventId, userId, admissionId, manager: standing.role === "organizer" };
}

function verify(access: Access, manager: boolean, admissionId?: string) {
  if (access.admissionId !== admissionId || access.manager !== manager)
    throw new AppError("forbidden", "你的身份或入场记录已变化，请刷新后重试");
}

export async function confirmAccess(runtime: Moderation, access: Access) {
  const current = await authorize(runtime, access.eventId, access.userId);
  verify(access, current.manager, current.admissionId);
}

export async function lockPublished(runtime: Moderation, tx: Transaction, access: Access) {
  const { eventId, userId } = access;
  await lockEvent(tx, eventId);
  const event = runtime.events.lockedGate
    ? requirePublished(await runtime.events.lockedGate(tx, eventId))
    : await publishedEvent(runtime, eventId);
  if (event.id.toLowerCase() !== eventId) throw missing();
  // 兼任管理员的成员，职责看 standing，入场编号和被举报内容的可见性看同一份锁内名单。
  const members = await membersOf(runtime, eventId, tx);
  const { standing } = await runtime.signups.standing({ event_id: eventId, user_id: userId }, tx);
  if (!standing) throw new AppError("forbidden", "请先加入本场活动");
  verify(access, standing.role === "organizer", members.admissions.get(userId));
  return { event, members };
}

export function present(row: RecordRow): ContentReport {
  return {
    id: row.id,
    event_id: row.eventId,
    activity_id: row.activityId,
    target_kind: row.targetKind,
    target_id: row.targetId,
    reason: row.reason,
    status: row.status,
    version: row.version,
    created_at: row.createdAt.toISOString(),
    resolved_at: row.resolvedAt?.toISOString() ?? null,
  };
}

export async function record(db: Reader, access: Access, id: string) {
  const [row] = await db
    .select()
    .from(reports)
    .where(
      and(
        eq(reports.eventId, access.eventId),
        eq(reports.id, id),
        access.manager ? undefined : eq(reports.reporterId, access.userId),
      ),
    );
  if (!row) throw missing();
  return row;
}

function after(cursor: RecordRow, manage: boolean) {
  const earlier = or(
    lt(reports.createdAt, cursor.createdAt),
    and(eq(reports.createdAt, cursor.createdAt), lt(reports.id, cursor.id)),
  );
  if (!manage) return earlier;
  const resolved = isNotNull(reports.resolvedAt);
  return cursor.status === "pending" ? or(resolved, earlier) : and(resolved, earlier);
}

export async function list(db: Reader, access: Access, query: ContentReportQuery) {
  const manage = query.scope === "manage";
  if (manage && !access.manager) throw denied();
  const cursor = query.cursor
    ? await record(db, { ...access, manager: manage }, query.cursor)
    : null;
  const priority = manage ? [desc(isNull(reports.resolvedAt))] : [];
  const rows = await db
    .select()
    .from(reports)
    .where(
      and(
        eq(reports.eventId, access.eventId),
        manage ? undefined : eq(reports.reporterId, access.userId),
        cursor ? after(cursor, manage) : undefined,
      ),
    )
    .orderBy(...priority, desc(reports.createdAt), desc(reports.id))
    .limit(51);
  return {
    items: rows.slice(0, 50).map(present),
    next_cursor: rows.length > 50 ? rows[49]!.id : null,
  };
}
