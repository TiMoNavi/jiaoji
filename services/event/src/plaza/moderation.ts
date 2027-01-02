import type {
  ContentReport,
  ContentReportPage,
  ContentReportQuery,
  CreateContentReport,
  ResolveContentReport,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { eventPostReports as entries, eventPosts } from "../db";
import { recordReportChange } from "../updates/record";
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

function after(cursor: ReportRow, manage: boolean) {
  const earlier = or(
    lt(entries.createdAt, cursor.createdAt),
    and(eq(entries.createdAt, cursor.createdAt), lt(entries.id, cursor.id)),
  );
  if (!manage) return earlier;
  const resolved = isNotNull(entries.resolvedAt);
  return cursor.status === "pending" ? or(resolved, earlier) : and(resolved, earlier);
}

export async function reports(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  query: ContentReportQuery,
): Promise<ContentReportPage> {
  const scope = await scopeFor(runtime, eventId, userId, query.scope);
  const manage = query.scope === "manage";
  const cursor = query.cursor ? await findReport(runtime.db, scope, query.cursor) : null;
  const priority = manage ? [desc(isNull(entries.resolvedAt))] : [];
  const rows = await runtime.db
    .select()
    .from(entries)
    .where(and(scope, cursor ? after(cursor, manage) : undefined))
    .orderBy(...priority, desc(entries.createdAt), desc(entries.id))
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

type Permission = { instanceId: string; admissionId: string | null | undefined };

async function permission(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  section: "posts" | "reports",
  locked?: { tx: PostTransaction; before: Permission },
): Promise<Permission> {
  const { instanceId, organizer, joinedAt } = await access(
    runtime,
    eventId,
    userId,
    section,
    locked?.tx,
  );
  const denied = () => new AppError("forbidden", "权限或入场记录已变化，请刷新后重试");
  if (section === "reports" && !organizer) throw denied();
  // 正式宿主能核实本次入场编号。旧的广场接口只有入场时间。
  let admissionId = joinedAt;
  if (runtime.signups.standing) {
    const { standing } = await runtime.signups.standing(
      { event_id: eventId.toLowerCase(), user_id: userId, verify_event: true },
      locked?.tx,
    );
    if (!standing?.event?.admission_id || standing.event.id !== eventId.toLowerCase())
      throw denied();
    if (section === "reports" && standing.role !== "organizer") throw denied();
    admissionId = standing.event.admission_id;
  }
  if (
    locked &&
    (instanceId !== locked.before.instanceId || admissionId !== locked.before.admissionId)
  )
    throw denied();
  return { instanceId, admissionId };
}

export async function reportPost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  input: CreateContentReport,
) {
  const before = await permission(runtime, eventId, userId, "posts");
  if (input.target_kind !== "post") {
    throw new AppError("validation_failed", "这里只能举报本场的广场帖子");
  }
  return runtime.db.transaction(async (tx) => {
    const { instanceId } = await permission(runtime, eventId, userId, "posts", { tx, before });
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
    if (!row) throw new AppError("conflict", "你已提交过举报，请查看处理进度");
    await recordReportChange(tx, row.eventId);
    return presentReport(row);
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

async function hidePost(tx: PostTransaction, row: ReportRow, now: Date) {
  await tx
    .update(eventPosts)
    .set({
      hiddenAt: now,
      pinned: false,
      version: sql`${eventPosts.version} + 1`,
    })
    .where(visiblePost(row.eventId, row.targetId, row.instanceId));
}

async function applyDecision(
  tx: PostTransaction,
  row: ReportRow,
  userId: string,
  input: ResolveContentReport,
  now: Date,
) {
  const hide = input.decision === "hide";
  if (hide) await hidePost(tx, row, now);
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
  await recordReportChange(tx, row.eventId);
  return presentReport(rows.find((item) => item.id === row.id)!);
}

export async function resolveReport(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  id: string,
  input: ResolveContentReport,
) {
  const before = await permission(runtime, eventId, userId, "reports");
  const scope = and(eq(entries.eventId, eventId), eq(entries.instanceId, before.instanceId))!;
  const initial = await findReport(runtime.db, scope, id);
  return runtime.db.transaction(async (tx) => {
    // 先锁帖子，再按固定顺序锁有关举报。帖子已删除时也能给举报人处理结果。
    const { instanceId } = await permission(runtime, eventId, userId, "reports", { tx, before });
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
