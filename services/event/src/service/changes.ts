import { outbox } from "@jiaoji/db";
import {
  outboxMessage,
  type EventEdit,
  type EventInfo,
  type NotificationTarget,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { checkOwner } from "./enrollment";
import { requireManager } from "./access";
import { memberOf } from "./members";
import { gateOf } from "./presentation";
import type { EventRuntime } from "./runtime";
import type { EventRow, EventSignups, Transaction } from "./types";
import { events } from "../db";
import { eq } from "drizzle-orm";

const instant = (time: string | null) => (time === null ? null : Date.parse(time));

export function timeChanged(before: EventInfo, after: EventInfo) {
  return (
    Boolean(before.time_pending) !== Boolean(after.time_pending) ||
    Boolean(before.untimed) !== Boolean(after.untimed) ||
    instant(before.starts_at) !== instant(after.starts_at) ||
    instant(before.ends_at) !== instant(after.ends_at)
  );
}

export function nextRevision(row: EventRow, info: EventInfo) {
  const changed = timeChanged(row.info, info) || row.info.location !== info.location;
  return row.changeRevision + (row.status === "published" && changed ? 1 : 0);
}

type AdmissionInfo = Pick<EventInfo, "starts_at" | "untimed" | "capacity">;

function shouldFill(row: EventRow, info: AdmissionInfo, policy: string | undefined, now: Date) {
  const opened = policy === "open" && row.joinPolicy !== "open";
  const extra =
    row.info.capacity !== null && (info.capacity === null || info.capacity > row.info.capacity);
  const started = (value: AdmissionInfo) =>
    value.untimed || !!(value.starts_at && Date.parse(value.starts_at) <= now.getTime());
  // 开场后空出的名额不会自动补。推迟开场或改回时间待定时，重新按原顺序检查候补。
  const postponed = started(row.info) && !started(info);
  return row.status === "published" && (opened || extra || postponed);
}

/** 锁外核实账号，锁内重新核对原场、创建者和报名状态。仅修改其他资料不依赖账号服务。 */
export async function verifiedCreator(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  edit?: EventEdit,
) {
  if (
    !edit ||
    (edit.capacity === undefined &&
      edit.join_policy !== "open" &&
      edit.starts_at === undefined &&
      edit.untimed === undefined)
  )
    return;
  await requireManager(runtime.signups, userId, eventId);
  const [row] = await runtime.db.select().from(events).where(eq(events.id, eventId));
  if (!row || !shouldFill(row, { ...row.info, ...edit }, edit.join_policy, runtime.clock())) return;
  if (row.settings.admissions_closed || (await checkOwner(runtime, row)).admissions_closed)
    throw new AppError("conflict", "活动已停止报名，不能递补，请保留原人数和“谁能来”设置");
  return { eventId: row.id, userId: row.createdBy };
}

export type VerifiedCreator = Awaited<ReturnType<typeof verifiedCreator>>;

/** 与活动修改共用一把锁。先按原报名人发改期通知，再让新递补者收到自己的入场通知。 */
export async function updateEnrollment(
  signups: EventSignups,
  tx: Transaction,
  before: EventRow,
  row: EventRow,
  creator: VerifiedCreator,
  userId: string,
) {
  if (row.status !== "published") return;
  // 同次保存也更新公告版本，但改期或改地点的提醒已指向同一主页。
  if (before.changeRevision !== row.changeRevision)
    await notifyMembers(signups, tx, row, "event_change");
  else if (before.announcementRevision !== row.announcementRevision && row.announcement.trim())
    await notifyMembers(signups, tx, row, "announcement", userId);
  if (!shouldFill(before, row.info, row.joinPolicy, row.updatedAt)) return;
  if (row.settings.admissions_closed) throw new AppError("conflict", "活动已停止报名，不能再递补");
  if (creator?.eventId !== row.id || creator.userId !== row.createdBy)
    throw new AppError("conflict", "报名设置已变化，请刷新后重新确认递补");
  if (!signups.fillWaitlist)
    throw new AppError("unavailable", "暂时不能递补，报名设置未更改，请稍后重试");
  const opening = before.joinPolicy !== "open" && row.joinPolicy === "open";
  await signups.fillWaitlist(tx, gateOf(row), opening);
}

export async function notifyMembers(
  signups: EventSignups,
  tx: Transaction,
  row: EventRow,
  kind: "event_cancelled" | "event_change" | "announcement",
  sender?: string,
) {
  if (!signups.noticeMembers)
    throw new AppError("unavailable", "暂时不能通知报名的人，活动未更改，请稍后重试");
  const cancelled = kind === "event_cancelled";
  const members = new Set(await signups.noticeMembers(tx, row.id, cancelled));
  if (sender) members.delete(sender.toLowerCase());
  const recipients = [...members];
  for (let start = 0; start < recipients.length; start += 5000) {
    await tx.insert(outbox).values(
      outboxMessage("notification.requested", row.id, {
        event_id: row.id,
        target_id: row.id,
        kind,
        version: kind === "announcement" ? row.announcementRevision : row.changeRevision,
        occurred_at: row.updatedAt.toISOString(),
        recipient_ids: recipients.slice(start, start + 5000),
      }),
    );
  }
}

export async function changeAvailable(
  runtime: Pick<EventRuntime, "db" | "signups">,
  input: NotificationTarget & { user_id: string },
) {
  if (input.event_id !== input.target_id) return false;
  const member = await memberOf(runtime.signups, input.event_id, input.user_id);
  if (!member || member.event_id !== input.event_id || member.role !== "member") return false;
  const [row] = await runtime.db
    .select({ status: events.status, version: events.changeRevision })
    .from(events)
    .where(eq(events.id, input.event_id));
  if (input.kind === "event_cancelled")
    return (
      row?.status === "cancelled" &&
      row.version === input.version &&
      ["active", "pending", "waitlisted"].includes(member.state)
    );
  return row?.status === "published" && input.version <= row.version && member.state === "active";
}
