import type { Transaction, Row, Viewer } from "./types";
import type { ActivityAction } from "@jiaoji/schema";
import { activities, activityActions } from "../db";
import { and, eq } from "drizzle-orm";
import type { ActivityRuntime } from "./runtime";
import { assertBeforeEnd, assertOpen, assertRunning, permits, viewer } from "./permissions";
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
  // 板块种类不会变，事务外先看一眼这个操作结束后还开不开
  const action = permittedAction(await find(db, eventId, id), actor, request);
  const deadline = action.afterEnd
    ? null
    : await assertRunning(runtime, eventId, actor, action.afterEnd === false);
  return change(runtime, eventId, actor, members, async (tx) => {
    const row = await find(tx, eventId, id, true);
    if (await actionRecorded(tx, id, userId, request)) return row;
    assertOpen(row, actor, action);
    const input = parse(action.input, request.input ?? {});
    const snapshot = { actor, rows: await listRows(tx, eventId), members };
    const execution = await context(runtime, row, snapshot);
    assertBeforeEnd(deadline, execution.now);
    const state = await action.apply(execution, input as never);
    await tx.insert(activityActions).values({
      activityId: id,
      actorId: userId,
      action: request.action,
      input: action.omitInput ? {} : (input as Record<string, unknown>),
      requestId: request.request_id,
    });
    if (state === row.state) return row;
    // version 只随主办方改配置而变：成员操作不应让主办方的编辑撞版本
    await tx.update(activities).set({ state, updatedAt: clock() }).where(eq(activities.id, id));
    return { ...row, state };
  });
}
