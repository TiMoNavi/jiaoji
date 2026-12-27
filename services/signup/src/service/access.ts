import type { SignupRuntime } from "./runtime";
import { outboxMessage, type EventGate, type MemberState } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { outbox, type Db } from "@jiaoji/db";
import type { Transaction } from "./types";
import { memberCan } from "@jiaoji/policy";
import { activeCount, memberRow, notFound } from "./members";
import { sql } from "drizzle-orm";

export async function gate(
  runtime: SignupRuntime,
  eventId: string,
): Promise<EventGate | undefined> {
  const { events } = runtime;

  return (await events.gates({ event_ids: [eventId] })).events[0];
}

/** 创建者在任何时候都算；其他人要已入场，且活动已发布 */
export async function standingRow(runtime: SignupRuntime, eventId: string, userId: string) {
  const { db } = runtime;

  const row = await memberRow(db, eventId, userId);
  if (row?.role === "organizer") return row;
  if (row?.state !== "active") return null;
  return (await gate(runtime, eventId))?.status === "published" ? row : null;
}

export async function byCode(runtime: SignupRuntime, code: string): Promise<EventGate> {
  const { events } = runtime;

  const [event] = (await events.gates({ invite_code: code })).events;
  if (event?.status !== "published") throw new AppError("not_found", "邀请码无效");
  return event;
}

/** 只有能管理的人看得到名单和改成员，对其他人一律当作活动不存在 */
export async function requireManager(tx: Db | Transaction, userId: string, eventId: string) {
  if (!memberCan(await memberRow(tx, eventId, userId), "manage")) throw notFound();
}

/** 报名、审批、退出和改职责共用活动锁。编号与 PostgreSQL 返回的 UUID 统一为小写。 */
export const lockEvent = (tx: Transaction, eventId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${eventId.toLowerCase()}))`);

export async function assertSeat(tx: Transaction, event: EventGate) {
  const { capacity, id } = event;
  if (capacity !== null && (await activeCount(tx, id)) >= capacity) {
    throw new AppError("conflict", "名额已满");
  }
}

export const ended = (event: EventGate, now: Date) =>
  event.ends_at !== null && Date.parse(event.ends_at) <= now.getTime();

export function stopped() {
  return new AppError("conflict", "本场活动已停止报名，请联系主办方");
}

export function assertAdmission(event: EventGate, now: Date) {
  if (event.status !== "published") throw notFound();
  if (ended(event, now)) throw new AppError("gone", "活动已经结束");
  if (event.admissions_closed) throw stopped();
}

export async function announce(
  tx: Transaction,
  eventId: string,
  userId: string,
  state: MemberState,
) {
  await tx.insert(outbox).values(
    outboxMessage("event.member.changed", eventId, {
      event_id: eventId,
      user_id: userId,
      state,
    }),
  );
}
