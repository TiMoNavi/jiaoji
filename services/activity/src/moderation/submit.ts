import { and, eq } from "drizzle-orm";
import type { CreateContentReport } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { contentReports as reports } from "../db";
import { shown, type BoardState } from "../board";
import { active, type State } from "../team/state";
import { membersOf } from "../service/states";
import { find, lockEvent } from "../service/store";
import type { Row, Snapshot, Transaction } from "../service/types";
import { missing, present, type Access, type Moderation } from "./records";

type Target = Exclude<CreateContentReport, { target_kind: "post" }>;

function visible(row: Row, target: Target, members: Snapshot["members"]) {
  if (!row.open) return false;
  const id = target.target_id.toLowerCase();
  if (target.target_kind === "team" && row.kind === "team") {
    const { teams } = active(row.state as State, members.roles, members.admissions);
    return Boolean(teams[id] && !teams[id].hidden);
  }
  return (
    target.target_kind === "project" &&
    row.kind === "board" &&
    shown(row.state as BoardState, members.roles).some(([entry]) => entry === id)
  );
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
  const members = await membersOf(runtime, eventId);
  if (!members.roles.has(userId)) throw missing();
  return runtime.db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const prior = await replay(tx, access, input);
    if (prior) return prior;
    const row = await find(tx, eventId, input.activity_id, true);
    if (!visible(row, input, members)) throw missing();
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
    return present(saved!);
  });
}
