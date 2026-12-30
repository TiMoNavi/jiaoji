import type { EventGate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { eventMembers } from "../db";
import { commitAction, preflight } from "./actions";
import { applicationOrder } from "./members";
import { checkHost, type HostCheck } from "./registration";
import { clearDecision } from "./review";
import type { SignupRuntime } from "./runtime";
import type { MemberRow, Transaction } from "./types";

const due = sql`${eventMembers.pendingDecision}->>'due'`;
const ready = (cutoff: string) =>
  and(isNotNull(eventMembers.pendingDecision), sql`${due} <= ${cutoff}`);

async function execute(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  rows: MemberRow[],
  host: HostCheck,
) {
  const { action, by, id } = rows[0]!.pendingDecision!;
  const request = {
    action,
    by,
    eventId: event.id,
    ids: rows.map((row) => row.userId),
    undoable: true,
  };
  try {
    await preflight(runtime, tx, event, rows, request, host);
    await commitAction(runtime, tx, event, rows, request, host);
  } catch (error) {
    // 撤权、取消、必填题或名额变化不能在以后偷偷生效。短暂的依赖故障则让整场回滚重试。
    if (
      !(error instanceof AppError) ||
      !["conflict", "forbidden", "not_found", "gone"].includes(error.code)
    )
      throw error;
    await clearDecision(runtime, tx, event, id, host);
  }
}

async function processEvent(runtime: SignupRuntime, eventId: string, cutoff: string) {
  const host = await checkHost(runtime, eventId);
  await runtime.db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    // 多实例可同时发现一个任务，取锁后只看此刻仍在该场次、尚未撤销的决定。
    const rows = await tx
      .select()
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), ready(cutoff)))
      .orderBy(asc(due), ...applicationOrder)
      .for("share");
    const groups = new Map<string, MemberRow[]>();
    for (const row of rows) {
      const id = row.pendingDecision!.id;
      const group = groups.get(id) ?? [];
      group.push(row);
      groups.set(id, group);
    }
    for (const group of groups.values()) await execute(runtime, tx, event, group, host);
  });
}

export async function finishReviews(runtime: SignupRuntime) {
  const cutoff = runtime.clock().toISOString();
  const dueEvents = await runtime.db
    .select({
      eventId: eventMembers.eventId,
    })
    .from(eventMembers)
    .where(ready(cutoff))
    .groupBy(eventMembers.eventId)
    .orderBy(sql`min(${due})`);
  const errors = [];
  for (const { eventId } of dueEvents) {
    try {
      await processEvent(runtime, eventId, cutoff);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "部分报名处理暂未完成，将自动重试");
  return dueEvents.length;
}
