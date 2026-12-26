import type { Transaction, Row, Viewer } from "./types";
import { outbox } from "@jiaoji/db";
import { type ActivityAction, outboxMessage, Uuid } from "@jiaoji/schema";
import type { ActionNotice } from "../framework";
import { activities, activityActions } from "../db";
import { and, eq } from "drizzle-orm";
import type { ActivityRuntime } from "./runtime";
import {
  assertBeforeEnd,
  assertOpen,
  assertRunning,
  publishedEvent,
  permits,
  viewer,
} from "./permissions";
import { context, membersOf, moduleOf, parse } from "./states";
import { change, find, listRows } from "./store";
import { AppError } from "@jiaoji/server";

async function actionRecorded(
  tx: Transaction,
  id: string,
  userId: string,
  request: ActivityAction,
) {
  const [done] = await tx
    .select({ id: activityActions.id })
    .from(activityActions)
    .where(
      and(
        eq(activityActions.activityId, id),
        eq(activityActions.actorId, userId),
        eq(activityActions.requestId, request.request_id),
      ),
    );
  return !!done;
}

function permittedAction(row: Row, actor: Viewer, request: ActivityAction) {
  const actions = moduleOf(row.kind).actions;
  const action = Object.hasOwn(actions, request.action) ? actions[request.action] : undefined;
  if (!action) throw new AppError("not_found", "没有这个操作");
  if (!permits(action, actor)) {
    throw new AppError("forbidden", "你不能做这个操作");
  }
  return action;
}

// 判重只看请求号。注销还需要清理针对本人的操作，其他输入不留副本。
function receipt(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || !("user_id" in input)) return {};
  const target = Uuid.safeParse(input.user_id);
  return target.success ? { user_id: target.data.toLowerCase() } : {};
}

async function saveAction(
  tx: Transaction,
  id: string,
  userId: string,
  request: ActivityAction,
  input: unknown,
) {
  await tx.insert(activityActions).values({
    activityId: id,
    actorId: userId,
    action: request.action,
    input: receipt(input),
    requestId: request.request_id,
  });
}

async function queueNotice(tx: Transaction, eventId: string, notice: ActionNotice, now: Date) {
  const { recipient_id, ...target } = notice;
  const message = outboxMessage("notification.requested", eventId, {
    ...target,
    event_id: eventId,
    recipient_ids: [recipient_id],
    occurred_at: now.toISOString(),
  });
  await tx.insert(outbox).values(message);
}

/** 事务外核实活动，避免在持有板块锁时等待其他服务。只有原队员本人退出
 * 已撤下的队伍可以跨过截止时间，拿到锁后再核对一次队伍和成员。 */
async function authorizeAction(
  runtime: ActivityRuntime,
  row: Row,
  actor: Viewer,
  request: ActivityAction,
) {
  const action = permittedAction(row, actor, request);
  if (action.mayExitAfterClosure?.(row.state, actor.userId, request.input)) {
    await publishedEvent(runtime, row.eventId);
    return { action, deadline: null, exitOnly: true };
  }
  const deadline = action.afterEnd
    ? null
    : await assertRunning(runtime, row.eventId, actor, action.afterEnd === false);
  return { action, deadline, exitOnly: false };
}

export async function act(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  request: ActivityAction,
) {
  const { db, clock } = runtime;

  const actor = await viewer(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  const before = await find(db, eventId, id);
  const { action, deadline, exitOnly } = await authorizeAction(runtime, before, actor, request);
  return change(runtime, eventId, actor, members, async (tx) => {
    const row = await find(tx, eventId, id, true);
    if (await actionRecorded(tx, id, userId, request)) return row;
    if (exitOnly && !action.mayExitAfterClosure?.(row.state, userId, request.input)) {
      throw new AppError("not_found", "本次退出已失效，请刷新后查看");
    }
    if (!exitOnly) assertOpen(row, actor, action);
    const input = parse(action.input, request.input ?? {});
    const snapshot = { actor, rows: await listRows(tx, eventId), members };
    const current = await context(runtime, row, snapshot);
    assertBeforeEnd(deadline, current.now);
    const state = await action.apply(current, input as never);
    await saveAction(tx, id, userId, request, input);
    if (state === row.state) return row;
    const notice = action.notification?.(current, state, input as never);
    if (notice) await queueNotice(tx, row.eventId, notice, current.now);
    // version 只随主办方改配置而变：成员操作不应让主办方的编辑撞版本
    await tx.update(activities).set({ state, updatedAt: clock() }).where(eq(activities.id, id));
    return { ...row, state };
  });
}
