import type { Db } from "@jiaoji/db";
import type { ContentReport, ContentReportQuery } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, lt, or } from "drizzle-orm";
import { contentReports as reports } from "../db";
import type { ActivityRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import { lockEvent } from "../service/store";
import { publishedEvent, requirePublished } from "../service/permissions";

export type Moderation = Pick<ActivityRuntime, "db" | "clock" | "events" | "signups">;
export type RecordRow = typeof reports.$inferSelect;
export type Reader = Pick<Db, "select"> | Transaction;
export type Access = { eventId: string; userId: string; manager: boolean };

export const missing = () => new AppError("not_found", "没有这条举报或对应内容");
export const denied = () => new AppError("forbidden", "只有本场管理者可以处理举报");
export const conflict = () => new AppError("conflict", "这条举报的状态已变化，请刷新后再查看");

export async function lockPublished(runtime: Moderation, tx: Transaction, eventId: string) {
  await lockEvent(tx, eventId);
  if (runtime.events.lockedGate) requirePublished(await runtime.events.lockedGate(tx, eventId));
}

export async function authorize(runtime: Moderation, event: string, user: string): Promise<Access> {
  const eventId = event.toLowerCase();
  const userId = user.toLowerCase();
  await publishedEvent(runtime, eventId);
  const { standing } = await runtime.signups.standing({ event_id: eventId, user_id: userId });
  if (!standing) throw new AppError("forbidden", "请先加入本场活动");
  return { eventId, userId, manager: standing.role === "organizer" };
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

export async function list(db: Reader, access: Access, query: ContentReportQuery) {
  const manage = query.scope === "manage";
  if (manage && !access.manager) throw denied();
  const cursor = query.cursor
    ? await record(db, { ...access, manager: manage }, query.cursor)
    : null;
  const earlier = cursor
    ? or(
        lt(reports.createdAt, cursor.createdAt),
        and(eq(reports.createdAt, cursor.createdAt), lt(reports.id, cursor.id)),
      )
    : undefined;
  const rows = await db
    .select()
    .from(reports)
    .where(
      and(
        eq(reports.eventId, access.eventId),
        manage ? undefined : eq(reports.reporterId, access.userId),
        earlier,
      ),
    )
    .orderBy(desc(reports.createdAt), desc(reports.id))
    .limit(51);
  return {
    items: rows.slice(0, 50).map(present),
    next_cursor: rows.length > 50 ? rows[49]!.id : null,
  };
}
