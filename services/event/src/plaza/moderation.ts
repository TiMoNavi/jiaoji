import type {
  ContentReport,
  ContentReportPage,
  ContentReportQuery,
  CreateContentReport,
  ResolveContentReport,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, lt, or, sql, type SQL } from "drizzle-orm";
import { eventPostReports as entries, eventPosts } from "../db";
import { access, visiblePost } from "./access";
import { sendDecisions } from "./notifications";
import type { PlazaRuntime } from "./runtime";
import type { PostTransaction, ReportRow } from "./types";

const PAGE_SIZE = 50;

function presentReport(row: ReportRow): ContentReport {
  return {
    id: row.id,
    event_id: row.eventId,
    instance_id: row.instanceId,
    target_id: row.targetId,
    target_kind: "post",
    activity_id: null,
    reason: row.reason,
    status: row.status,
    version: row.version,
    created_at: row.createdAt.toISOString(),
    resolved_at: row.resolvedAt?.toISOString() ?? null,
  };
}

async function scopeFor(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  scope: ContentReportQuery["scope"] | "detail",
) {
  const { organizer, instanceId } = await access(runtime, eventId, userId, "reports");
  if (scope === "manage" && !organizer) {
    throw new AppError("forbidden", "只有本场管理者能查看和处理全场举报");
  }
  return and(
    eq(entries.eventId, eventId),
    eq(entries.instanceId, instanceId),
    scope === "mine" || !organizer ? eq(entries.reporterId, userId) : undefined,
  )!;
}

async function findReport(db: PlazaRuntime["db"], scope: SQL, id: string) {
  const [row] = await db
    .select()
    .from(entries)
    .where(and(scope, eq(entries.id, id)));
  if (!row) throw new AppError("not_found", "找不到这条举报，请刷新后再试");
  return row;
}

export async function report(runtime: PlazaRuntime, eventId: string, userId: string, id: string) {
  const scope = await scopeFor(runtime, eventId, userId, "detail");
  const row = await findReport(runtime.db, scope, id);
  const current = await access(runtime, eventId, userId, "reports");
  if (!current.organizer && row.reporterId !== userId)
    throw new AppError("not_found", "这条举报已不可见");
  return presentReport(row);
}

export async function reports(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  query: ContentReportQuery,
): Promise<ContentReportPage> {
  const scope = await scopeFor(runtime, eventId, userId, query.scope);
  const after = query.cursor ? await findReport(runtime.db, scope, query.cursor) : null;
  const page = after
    ? or(
        lt(entries.createdAt, after.createdAt),
        and(eq(entries.createdAt, after.createdAt), lt(entries.id, after.id)),
      )
    : undefined;
  const rows = await runtime.db
    .select()
    .from(entries)
    .where(and(scope, page))
    .orderBy(desc(entries.createdAt), desc(entries.id))
    .limit(PAGE_SIZE + 1);
  await scopeFor(runtime, eventId, userId, query.scope);
  return {
    items: rows.slice(0, PAGE_SIZE).map(presentReport),
    next_cursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1]!.id : null,
  };
}

async function previousRequest(
  tx: PostTransaction,
  eventId: string,
  userId: string,
  input: CreateContentReport,
  instanceId: string,
) {
  const [row] = await tx
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.eventId, eventId),
        eq(entries.reporterId, userId),
        eq(entries.requestId, input.request_id),
      ),
    );
  if (!row) return;
  if (
    row.instanceId !== instanceId ||
    row.targetId !== input.target_id.toLowerCase() ||
    row.reason !== input.reason
  ) {
    throw new AppError("conflict", "该请求编号已被使用，请刷新后重试");
  }
  return presentReport(row);
}

async function lockTarget(
  tx: PostTransaction,
  eventId: string,
  targetId: string,
  instanceId: string,
) {
  const [row] = await tx
    .select({ hiddenAt: eventPosts.hiddenAt })
    .from(eventPosts)
    .where(
      and(
        eq(eventPosts.eventId, eventId),
        eq(eventPosts.id, targetId),
        eq(eventPosts.instanceId, instanceId),
      ),
    )
    .for("update");
  return row;
}

export async function reportPost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  input: CreateContentReport,
) {
  await access(runtime, eventId, userId);
  if (input.target_kind !== "post") {
    throw new AppError("validation_failed", "这里只能举报本场的广场帖子");
  }
  return runtime.db.transaction(async (tx) => {
    const { instanceId } = await access(runtime, eventId, userId, "posts", tx);
    const target = await lockTarget(tx, eventId, input.target_id, instanceId);
    const previous = await previousRequest(tx, eventId, userId, input, instanceId);
    if (previous) return previous;
    if (!target || target.hiddenAt) throw new AppError("not_found", "这条帖子不存在，或已被撤下");
    const [row] = await tx
      .insert(entries)
      .values({
        eventId,
        instanceId,
        reporterId: userId,
        targetId: input.target_id,
        requestId: input.request_id,
        reason: input.reason,
        createdAt: runtime.clock(),
      })
      .onConflictDoNothing()
      .returning();
    if (row) return presentReport(row);
    throw new AppError("conflict", "你已提交过举报，请查看处理进度");
  });
}

function replay(row: ReportRow, userId: string, input: ResolveContentReport) {
  if (row.status === "pending" && row.version === input.version) return false;
  const requested = input.decision === "hide" ? "hidden" : "kept";
  if (
    row.decidedBy === userId &&
    row.decisionId === input.request_id.toLowerCase() &&
    row.version === input.version + 1 &&
    row.status === requested
  ) {
    return true;
  }
  throw new AppError("version_conflict", "举报状态已变化，请刷新后查看");
}

async function applyDecision(
  tx: PostTransaction,
  row: ReportRow,
  userId: string,
  input: ResolveContentReport,
  now: Date,
) {
  const hide = input.decision === "hide";
  if (hide) {
    await tx
      .update(eventPosts)
      .set({
        hiddenAt: now,
        pinned: false,
        version: sql`${eventPosts.version} + 1`,
      })
      .where(visiblePost(row.eventId, row.targetId, row.instanceId));
  }
  const rows = await tx
    .update(entries)
    .set({
      status: hide ? "hidden" : "kept",
      version: row.version + 1,
      resolvedAt: now,
      decidedBy: userId,
      decisionId: input.request_id,
    })
    .where(
      and(
        eq(entries.eventId, row.eventId),
        eq(entries.instanceId, row.instanceId),
        eq(entries.targetId, row.targetId),
        eq(entries.status, "pending"),
        hide ? undefined : eq(entries.id, row.id),
      ),
    )
    .returning();
  await sendDecisions(tx, rows);
  return presentReport(rows.find((item) => item.id === row.id)!);
}

export async function resolveReport(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  id: string,
  input: ResolveContentReport,
) {
  const scope = await scopeFor(runtime, eventId, userId, "manage");
  const initial = await findReport(runtime.db, scope, id);
  return runtime.db.transaction(async (tx) => {
    // 先锁帖子，再按固定顺序锁有关举报。帖子已删除时也能给举报人处理结果。
    const { organizer, instanceId } = await access(runtime, eventId, userId, "reports", tx);
    if (!organizer) throw new AppError("forbidden", "管理权限已变化，请刷新后重试");
    const target = await lockTarget(tx, eventId, initial.targetId, instanceId);
    const rows = await tx
      .select()
      .from(entries)
      .where(
        and(
          scope,
          eq(entries.targetId, initial.targetId),
          or(eq(entries.id, id), eq(entries.status, "pending")),
        ),
      )
      .orderBy(entries.id)
      .for("update");
    const row = rows.find((item) => item.id === initial.id);
    if (!row) throw new AppError("not_found", "这条举报已不存在");
    if (replay(row, userId, input)) return presentReport(row);
    if ((!target || target.hiddenAt) && input.decision === "keep") {
      throw new AppError("conflict", "帖子已被删除或撤下，无法保留，请选择撤下");
    }
    return applyDecision(tx, row, userId, input, runtime.clock());
  });
}
