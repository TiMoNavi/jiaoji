import { EventStatus, JoinPolicy, type InitialSetup, type RosterEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lockedRow } from "./access";
import { countsOf } from "./members";
import { gateOf } from "./presentation";
import type { EventRuntime } from "./runtime";
import type { EventRow, Transaction } from "./types";

export const rosterEvent = (row: EventRow): RosterEvent => ({
  id: row.id,
  title: row.info.title,
  ends_at: row.info.ends_at ?? null,
  status: EventStatus.parse(row.status),
  join_policy: JoinPolicy.parse(row.joinPolicy),
  ...(row.settings.admissions_closed || row.status === "cancelled"
    ? { admissions_closed: true }
    : {}),
});

// 旧版注销只记录普通暂停，新的注销消息也可能还在路上。在事务外核实创建者。
export async function checkOwner(runtime: Pick<EventRuntime, "cardsOf">, row: EventRow) {
  const unavailable = () => new AppError("unavailable", "暂时无法核实主办方状态，请稍后重试");
  const cards = await runtime.cardsOf([row.createdBy]).catch(() => {
    throw unavailable();
  });
  const owner = cards.get(row.createdBy);
  if (owner?.id !== row.createdBy) throw unavailable();
  if (owner.status === "deleting") return { ...rosterEvent(row), admissions_closed: true };
  if (owner.status !== "active") throw unavailable();
  return rosterEvent(row);
}

async function current(tx: Transaction, eventId: string, code?: string) {
  const row = await lockedRow(tx, eventId);
  if (code !== undefined && (row.status !== "published" || row.inviteCode !== code.toUpperCase())) {
    throw new AppError("not_found", "邀请码无效");
  }
  return row;
}

export async function lockedGate(tx: Transaction, eventId: string, code?: string) {
  return gateOf(await current(tx, eventId, code));
}
export function checkInitialDraft(
  row: EventRow,
  userId: string,
  setup: InitialSetup,
  allowPublished = false,
) {
  if (
    userId.toLowerCase() !== setup.expected_user_id.toLowerCase() ||
    row.createdBy !== userId.toLowerCase()
  )
    throw new AppError("forbidden", "请使用创建活动时的账号再试");
  if (
    (row.status !== "draft" && !(allowPublished && row.status === "published")) ||
    row.setupPending ||
    row.setupSourceId ||
    row.setupRequest !== setup.request_id.toLowerCase() ||
    !row.templateId
  )
    throw new AppError("conflict", "原活动已变更，请回到我的活动核对");
}

export async function lockedBrief(
  tx: Transaction,
  eventId: string,
  code?: string,
  initial?: InitialSetup & { user_id: string },
) {
  const row = await current(tx, eventId, code);
  if (initial) checkInitialDraft(row, initial.user_id, initial);
  return rosterEvent(row);
}

// 修改谁能来时，与名单写入串行，在同一事务中读取当前名单和待审批人数。
export async function verifyEnrollment(
  runtime: EventRuntime,
  tx: Transaction,
  row: EventRow,
  live: boolean,
) {
  const status = await runtime.rosters.enrollment({ event_id: row.id }, tx).catch(() => {
    throw new AppError("unavailable", "暂时无法核对名单，请稍后重试。其他设置仍可单独保存");
  });
  if (status.configured && !status.admits)
    throw new AppError("conflict", "名单目前只填资料。先将用途改为直通，再选择只限名单");
  if (row.status === "published") {
    const { pending, waitlisted } = await countsOf(runtime.signups, row.id, tx);
    if (pending || waitlisted)
      throw new AppError("conflict", "请先处理待审核和候补的人，再改为只限名单");
  }
  if (live && !(status.configured && status.admits && status.ready))
    throw new AppError("conflict", "只限名单的活动请先导入有效名单，并设置可用的核验方式");
}
