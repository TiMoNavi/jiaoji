import { memberCan } from "@jiaoji/policy";
import {
  waitlistEnabled,
  type EventGate,
  type MemberAction,
  type MemberState,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray } from "drizzle-orm";
import { eventMembers } from "../db";
import { assertAdmission } from "./access";
import { applicationOrder, memberRow, notFound } from "./members";
import {
  admitApplicants,
  canPromote,
  freeSeats,
  full,
  promotable,
  promoteWaiting,
  replenish,
} from "./queue";
import { type HostCheck, verified } from "./registration";
import { transition } from "./transitions";
import type { SignupRuntime } from "./runtime";
import type { MemberRow, Transaction } from "./types";

export type Request = {
  by: string;
  eventId: string;
  ids: string[];
  action: MemberAction | "promote";
  expected_state?: MemberState;
  undoable?: boolean;
};

export const changed = () => new AppError("conflict", "申请状态已变化，请刷新名单后再决定");

export function targets(db: Transaction | SignupRuntime["db"], request: Request) {
  return db
    .select()
    .from(eventMembers)
    .where(
      and(eq(eventMembers.eventId, request.eventId), inArray(eventMembers.userId, request.ids)),
    )
    .orderBy(...applicationOrder);
}

function assertTarget(row: MemberRow, owner: boolean, { action, undoable }: Request) {
  if (row.role === "organizer") throw new AppError("conflict", "不能对主办方做这个操作");
  if (row.duties.includes("admin") && !owner)
    throw new AppError("forbidden", "只有创建者能移出管理员");
  if (row.state === "left") throw new AppError("not_found", "这位成员不在活动中");
  if (action === "remove" && row.state === "removed") throw changed();
  if (action === "reject" && row.state !== "pending")
    throw new AppError("conflict", "只能拒绝待审核的申请");
  if (action === "allow_reapply" && row.state !== "removed")
    throw new AppError("conflict", "只能允许仍被移出的人重新报名，请刷新名单");
  if (action === "promote" && row.state !== "waitlisted") throw changed();
  if (action === "approve" && row.state !== "pending" && (undoable || row.state !== "removed"))
    throw changed();
}

export async function authorize(
  tx: Transaction,
  event: EventGate,
  rows: MemberRow[],
  request: Request,
) {
  if (event.status !== "published") throw notFound();
  const manager = await memberRow(tx, event.id, request.by, true);
  if (!memberCan(manager, "manage")) throw notFound();
  if (!rows.length || rows.length !== request.ids.length) throw changed();
  for (const row of rows) assertTarget(row, manager?.role === "organizer", request);
}

async function checkSeats(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  rows: MemberRow[],
  action: Request["action"],
) {
  const applicants = action === "approve" && rows.every((row) => row.state === "pending");
  if (applicants && waitlistEnabled(event)) return;
  const free = await freeSeats(tx, event, runtime.clock());
  if (free < rows.length) throw full();
  // 撤销先落库、创建者状态仍在核对时，开场前的原候补继续享有优先权。
  if (applicants || !(await canPromote(tx, event, runtime.clock()))) return;
  const ready = new Set(await promotable(runtime, tx, event));
  if (action === "promote" && !rows.every((row) => ready.has(row.userId)))
    throw new AppError("conflict", "开场前按候补顺序递补，请刷新名单");
  if (action === "approve" && free - ready.size < rows.length) throw full();
}

export async function preflight(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  rows: MemberRow[],
  request: Request,
  host?: HostCheck,
) {
  const { action } = request;
  await authorize(tx, event, rows, request);
  if (action === "remove" || action === "reject") return;
  assertAdmission(event, runtime.clock());
  if (action === "allow_reapply") return;
  const ids = rows.map((row) => row.userId);
  await checkSeats(runtime, tx, event, rows, action);
  if ((await verified(runtime, tx, event.id, ids)).size !== ids.length) {
    throw new AppError("conflict", "请先由参加者补齐本场最新的必填报名题，提交后重试", {
      registration_required: true,
    });
  }
  if (!host) throw changed();
  await host(tx);
  assertAdmission(event, runtime.clock());
}

export async function commitAction(
  runtime: SignupRuntime,
  tx: Transaction,
  event: EventGate,
  rows: MemberRow[],
  request: Request,
  host?: HostCheck,
) {
  const { action } = request;
  const eventId = event.id;
  const ids = rows.map((row) => row.userId);
  const now = runtime.clock();
  if (action === "approve" && rows.every((row) => row.state === "pending")) {
    await promoteWaiting(runtime, tx, event);
    await admitApplicants(tx, event, ids, now, true);
    return;
  }
  const promoted = action === "promote";
  const active = promoted || action === "approve";
  const state = active ? "active" : action === "remove" ? "removed" : "left";
  await transition(tx, { eventId, ids, state, now, promoted });
  if (
    host &&
    action === "remove" &&
    rows.some((row) => row.state === "active" || row.state === "waitlisted")
  )
    await replenish(runtime, tx, event, host);
}
