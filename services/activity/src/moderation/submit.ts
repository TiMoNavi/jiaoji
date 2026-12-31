import { and, eq } from "drizzle-orm";
import type { CreateContentReport } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { contentReports as reports } from "../db";
import { hasMemberPage, isUpcoming } from "../opening";
import { configuredRows } from "../presets/status";
import { moduleOf } from "../service/states";
import { find, listSettings } from "../service/store";
import type { Transaction } from "../service/types";
import { recordReportChange } from "./notifications";
import { lockPublished, missing, present, type Access, type Moderation } from "./records";

type Target = Exclude<CreateContentReport, { target_kind: "post" }>;

async function visibleTarget(
  tx: Transaction,
  target: Target,
  { event, members }: Awaited<ReturnType<typeof lockPublished>>,
  now: Date,
) {
  const row = await find(tx, event.id, target.activity_id, true);
  if (!row.open || !hasMemberPage(row.kind) || isUpcoming(row.config, now)) throw missing();
  const settings = await listSettings(tx, event.id, true);
  const visible = configuredRows(settings, event, members.admissions);
  if (!visible.some((item) => item.id === row.id)) throw missing();
  const id = target.target_id.toLowerCase();
  if (!moduleOf(row.kind).reportable?.(row, target.target_kind, id, members)) throw missing();
  return row;
}

async function replay(tx: Transaction, access: Access, input: Target) {
  const mine = and(eq(reports.eventId, access.eventId), eq(reports.reporterId, access.userId));
  const [prior] = await tx
    .select()
    .from(reports)
    .where(and(mine, eq(reports.requestId, input.request_id)));
  if (!prior) return;
  if (
    prior.targetId !== input.target_id.toLowerCase() ||
    prior.activityId !== input.activity_id.toLowerCase() ||
    prior.targetKind !== input.target_kind ||
    prior.reason !== input.reason
  ) {
    throw new AppError("conflict", "提交编号已使用，请刷新后重新举报");
  }
  return present(prior);
}

async function assertFresh(tx: Transaction, access: Access, input: Target) {
  const [existing] = await tx
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.eventId, access.eventId),
        eq(reports.activityId, input.activity_id),
        eq(reports.reporterId, access.userId),
        eq(reports.targetId, input.target_id),
        eq(reports.status, "pending"),
      ),
    );
  if (existing) throw new AppError("conflict", "已经举报过，请查看处理进度");
}

export async function submit(runtime: Moderation, access: Access, input: CreateContentReport) {
  if (input.target_kind === "post") throw new AppError("validation_failed", "帖子请从广场举报");
  const { eventId, userId } = access;
  return runtime.db.transaction(async (tx) => {
    const current = await lockPublished(runtime, tx, access);
    const prior = await replay(tx, access, input);
    if (prior) return prior;
    const row = await visibleTarget(tx, input, current, runtime.clock());
    await assertFresh(tx, access, input);
    const [saved] = await tx
      .insert(reports)
      .values({
        eventId,
        reporterId: userId,
        activityId: row.id,
        targetKind: input.target_kind,
        targetId: input.target_id,
        reason: input.reason,
        requestId: input.request_id,
        createdAt: runtime.clock(),
      })
      .returning();
    await recordReportChange(tx, eventId);
    return present(saved!);
  });
}
