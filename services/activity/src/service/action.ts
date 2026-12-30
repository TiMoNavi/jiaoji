import type { Transaction, Row, Viewer } from "./types";
import { createHash } from "node:crypto";
import { outbox } from "@jiaoji/db";
import { recordActivityChange } from "./updates";
import { type ActivityAction, findBlock, outboxMessage, Uuid } from "@jiaoji/schema";
import type { ActionNotice } from "../framework";
import { attendanceSources } from "../attendance/ledger";
import { activities, activityActions } from "../db";
import { and, eq } from "drizzle-orm";
import type { ActivityRuntime } from "./runtime";
import {
  assertBeforeEnd,
  assertOpen,
  assertRunning,
  eventDeadline,
  publishedEvent,
  permits,
  viewer,
} from "./permissions";
import { canViewMembers, context, membersOf, moduleOf, parse } from "./states";
import { change, find, listRows } from "./store";
import { AppError } from "@jiaoji/server";

async function previousAction(
  tx: Pick<Transaction, "select">,
  id: string,
  userId: string,
  request: ActivityAction,
) {
  const [done] = await tx
    .select({ action: activityActions.action, input: activityActions.input })
    .from(activityActions)
    .where(
      and(
        eq(activityActions.activityId, id),
        eq(activityActions.actorId, userId),
        eq(activityActions.requestId, request.request_id),
      ),
    );
  return done;
}

type Receipt = Awaited<ReturnType<typeof previousAction>>;

function targetTeam(input: unknown) {
  if (!input || typeof input !== "object" || !("team_id" in input)) return;
  return Uuid.safeParse(input.team_id).data?.toLowerCase();
}

function sameExit(done: Receipt, request: ActivityAction, admissionId?: string) {
  return !!(
    admissionId &&
    done?.action === "leave" &&
    request.action === "leave" &&
    done.input.admission_id === admissionId &&
    done.input.exited_team &&
    done.input.exited_team === targetTeam(request.input)
  );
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

// 已撤下队伍的退出允许在关板后重试。只记撤下目标与当次入场号，不保存自由文本。
function receipt(input: unknown, exitAdmission?: string): Record<string, string> {
  if (exitAdmission) {
    const team = targetTeam(input);
    if (team) return { exited_team: team, admission_id: exitAdmission };
  }
  if (!input || typeof input !== "object" || !("user_id" in input)) return {};
  const target = Uuid.safeParse(input.user_id);
  return target.success ? { user_id: target.data.toLowerCase() } : {};
}

function previouslyRecorded(
  row: Row,
  done: Receipt,
  action: string,
  input: unknown,
  personal?: string,
) {
  if (done?.action !== action) return false;
  if (personal) return done.input.personal === personal;
  const queries = Object.values(moduleOf(row.kind).queries ?? {});
  if (!queries.some((query) => "targetsOf" in query && query.targetsOf === action)) return true;
  const target = receipt(input).user_id;
  return Boolean(target && done.input.user_id === target);
}

async function saveAction(
  tx: Transaction,
  id: string,
  userId: string,
  request: ActivityAction,
  input: Record<string, string>,
) {
  await tx.insert(activityActions).values({
    activityId: id,
    actorId: userId,
    action: request.action,
    input,
    requestId: request.request_id,
  });
}

async function queueUpdates(
  tx: Transaction,
  row: Row,
  notice: ActionNotice | null | undefined,
  now: Date,
) {
  const { eventId } = row;
  if (attendanceSources.some((source) => source.kind === row.kind)) {
    const update = outboxMessage("activity.checkin.changed", eventId, { event_id: eventId });
    await tx.insert(outbox).values(update);
  }
  if (!notice) return;
  if (!findBlock(row.kind)?.notifications.includes(notice.kind))
    throw new AppError("validation_failed", "此板块没有登记这类通知");
  const { recipient_id, ...target } = notice;
  const message = outboxMessage("notification.requested", eventId, {
    ...target,
    event_id: eventId,
    recipient_ids: [recipient_id],
    occurred_at: now.toISOString(),
  });
  await tx.insert(outbox).values(message);
}

/** 事务外核实活动，避免持锁等待其他服务。撤下队伍的本人退出和
 * 管理者处置他人内容，都须在拿到锁后核对目标。 */
async function authorizeAction(
  runtime: ActivityRuntime,
  row: Row,
  actor: Viewer,
  request: ActivityAction,
  admissionId?: string,
) {
  const action = permittedAction(row, actor, request);
  if (action.mayWithdraw?.(request.input)) {
    await publishedEvent(runtime, row.eventId);
    return { action, deadline: null, exitOnly: false, withdrawal: true };
  }
  const canExit = action.mayExitAfterClosure;
  if (
    canExit &&
    (canExit(row.state, actor.userId, request.input) ||
      sameExit(
        await previousAction(runtime.db, row.id, actor.userId, request),
        request,
        admissionId,
      ))
  ) {
    await publishedEvent(runtime, row.eventId);
    return { action, deadline: null, exitOnly: true };
  }
  if (action.mayModerate && actor.role === "organizer") {
    return { action, deadline: await eventDeadline(runtime, row.eventId), exitOnly: false };
  }
  const deadline = action.afterEnd
    ? null
    : await assertRunning(runtime, row.eventId, actor, action.afterEnd === false);
  const roster =
    actor.role === "organizer" ||
    (action.requiresMemberList?.(row.config) && (await canViewMembers(runtime, row.eventId)));
  return { action, deadline, exitOnly: false, roster };
}

function checkWindow(
  row: Row,
  scope: Awaited<ReturnType<typeof authorizeAction>>,
  current: Awaited<ReturnType<typeof context>>,
  input: unknown,
  replaying: boolean,
) {
  const { action, deadline, exitOnly } = scope;
  if (action.requiresMemberList?.(current.config) && !scope.roster)
    throw new AppError("forbidden", "当前无法查看参赛名单，请联系主办方");
  if (exitOnly) return;
  if (
    current.actor.role === "organizer" &&
    action.mayModerate?.(current, input as never, replaying)
  )
    return;
  if (scope.withdrawal) {
    if (!action.mayWithdraw?.(input) || !action.checkAvailability)
      throw new AppError("forbidden", "撤回请求已变化，请刷新后重试");
  } else {
    assertOpen(row, current.actor, action);
    assertBeforeEnd(deadline, current.now);
  }
  action.checkAvailability?.(current, input as never, replaying);
}

// 同一请求号不能改成另一个对象或另一次入场，也不能把撤回改为授权。回执不存分工原文。
function personalKey(input: unknown, admission?: string) {
  if (!admission) throw new AppError("forbidden", "本次入场已变化，请刷新后重试");
  return createHash("sha256").update(admission).update(JSON.stringify(input)).digest("hex");
}

// 版本只随主办方修改配置而变，成员操作不打断正在编辑的主办方。
async function saveState(tx: Transaction, row: Row, state: Row["state"], updatedAt: Date) {
  await tx.update(activities).set({ state, updatedAt }).where(eq(activities.id, row.id));
  await recordActivityChange(tx, row);
  return { ...row, state };
}

export async function act(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  request: ActivityAction,
) {
  const actor = await viewer(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  const before = await find(runtime.db, eventId, id);
  const admission = members.admissions.get(userId);
  const scope = await authorizeAction(runtime, before, actor, request, admission);
  const { action, exitOnly } = scope;
  return change(runtime, eventId, actor, members, async (tx) => {
    const row = await find(tx, eventId, id, true);
    const done = await previousAction(tx, id, userId, request);
    const input = parse(action.input, request.input ?? {});
    const snapshot = { actor, rows: await listRows(tx, eventId), members };
    const current = await context(runtime, row, snapshot);
    const personal =
      action.mayWithdraw || action.bindReceipt ? personalKey(input, admission) : undefined;
    const replaying = previouslyRecorded(row, done, request.action, input, personal);
    checkWindow(row, scope, current, input, replaying);
    if (replaying && (!exitOnly || sameExit(done, request, admission))) return row;
    if (done) throw new AppError("conflict", "请求编号已使用，请刷新后重试");
    if (exitOnly && !action.mayExitAfterClosure?.(row.state, userId, request.input)) {
      throw new AppError("not_found", "本次退出已失效，请刷新后查看");
    }
    const state = await action.apply(current, input as never);
    const fields = personal ? { personal } : receipt(input, exitOnly ? admission : undefined);
    await saveAction(tx, id, userId, request, fields);
    if (state === row.state) return row;
    const notice = action.notification?.(current, state, input as never);
    await queueUpdates(tx, row, notice, current.now);
    return saveState(tx, row, state, runtime.clock());
  });
}
