import type { Db } from "@jiaoji/db";
import { canInEvent } from "@jiaoji/policy";
import { AppError } from "@jiaoji/server";
import { sql } from "drizzle-orm";
import { eventEnd, retentionPeriod, type NeedSources } from "../needs/access";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
export interface PersonScope {
  userId: string;
  admissionId: string;
  eventId: string;
}
type EventActor = { event_id: string; user_id: string };
interface Seat {
  id: string;
  role: "member" | "organizer";
  admission_id?: string;
}

export interface FeedbackSources {
  events: Pick<NeedSources["events"], "gates">;
  identity: NeedSources["identity"];
  signups: {
    roster(input: { event_id: string }): Promise<{ members: Seat[] }>;
    standing(input: EventActor): Promise<{ standing: { role: "member" | "organizer" } | null }>;
  };
  activities: {
    attendance(input: { event_id: string }): Promise<{ enabled: boolean; user_ids: string[] }>;
  };
  contact: {
    meetingSource(
      input: EventActor & { grant_id: string },
    ): Promise<{ accepted: boolean; recommendation_id: string | null }>;
  };
  profiles: {
    publishedAt(input: { user_id: string }): Promise<{ at: Date | null; public_page: boolean }>;
  };
}

export function unavailable() {
  return new AppError("unavailable", "暂时无法核对反馈，请稍后重试");
}

// SQL 错误可能包含回答或介绍编号，不能交给通用日志。
export async function protectFeedback<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unavailable();
  }
}

export async function lockFeedback(tx: Pick<Db, "execute">, eventId: string, exclusive = false) {
  const id = "match:feedback:" + eventId.toLowerCase();
  await tx.execute(
    exclusive
      ? sql`select pg_advisory_xact_lock(hashtext(${id}))`
      : sql`select pg_advisory_xact_lock_shared(hashtext(${id}))`,
  );
}

async function feedbackWindow(sources: FeedbackSources, eventId: string, report: boolean) {
  const { events } = await sources.events.gates({ event_ids: [eventId] });
  const [gate] = events;
  if (events.length !== 1 || !gate || gate.id !== eventId)
    throw new AppError("not_found", "找不到这场活动");
  if (gate.status !== "published" && !(report && gate.status === "cancelled"))
    throw new AppError("not_found", "未找到已发布的活动");
  const end = eventEnd(gate);
  if (Number.isNaN(end)) throw unavailable();
  return { until: end + retentionPeriod, status: gate.status };
}

export async function deadline(sources: FeedbackSources, eventId: string) {
  return (await feedbackWindow(sources, eventId, false)).until;
}

async function verifiedSeat(sources: FeedbackSources, userId: string, eventId: string) {
  const [{ members }, { cards }] = await Promise.all([
    sources.signups.roster({ event_id: eventId }),
    sources.identity.cards({ ids: [userId] }),
  ]);
  const seat = members.find((person) => person.id === userId);
  if (!seat?.admission_id || !cards.some((card) => card.id === userId && card.status === "active"))
    throw new AppError("forbidden", "只有本场有效成员可以查看反馈");
  return { role: seat.role, admissionId: seat.admission_id };
}

export async function participant(
  sources: FeedbackSources,
  userId: string,
  eventId: string,
): Promise<PersonScope> {
  const { admissionId } = await verifiedSeat(sources, userId, eventId);
  return { userId, eventId, admissionId };
}

export async function requireManager(sources: FeedbackSources, userId: string, eventId: string) {
  const { standing } = await sources.signups.standing({ event_id: eventId, user_id: userId });
  if (!standing || !canInEvent(standing, "manage"))
    throw new AppError("forbidden", "仅主办方和管理员可看汇总");
  const seat = await verifiedSeat(sources, userId, eventId);
  // 管理权限可能来自职责。取消后只认名册上的原始创建者身份。
  const { status } = await feedbackWindow(sources, eventId, true);
  if (status === "cancelled" && seat.role !== "organizer")
    throw new AppError("forbidden", "活动已取消，仅创建者可查看汇总");
  return seat;
}

export function assertBeforeCleanup(until: number, clock: () => Date) {
  if (+clock() >= until) throw new AppError("conflict", "本场反馈已结束，个人记录不再提供");
}
