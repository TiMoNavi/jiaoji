import type { ActivityFeedback, EventGate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { manager, viewer } from "../service/permissions";
import type { ActivityRuntime } from "../service/runtime";

export type FeedbackRuntime = Pick<ActivityRuntime, "db" | "clock" | "events" | "signups">;
export const retentionMs = 30 * 24 * 60 * 60 * 1000;

export function stateAt(endsAt: string | null, now: Date): ActivityFeedback["state"] {
  if (endsAt === null) return "upcoming";
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end)) throw new AppError("conflict", "无法确认活动结束时间，请联系主办方");
  if (now.getTime() < end) return "upcoming";
  return now.getTime() < end + retentionMs ? "open" : "closed";
}

export function requireOpen(endsAt: string | null, now: Date) {
  const state = stateAt(endsAt, now);
  if (state === "upcoming") throw new AppError("conflict", "活动结束后才能评价，请稍后再来");
  if (state === "closed") throw new AppError("conflict", "活动评价已截止，请返回活动回顾");
}

/** 只认查询范围内唯一一份活动信息，矛盾的结束时间等待下一轮复核。 */
export async function eventWindows(runtime: Pick<FeedbackRuntime, "events">, ids: string[]) {
  const { events } = await runtime.events.gates({ event_ids: ids });
  const wanted = new Set(ids);
  const verified = new Map<string, EventGate | null>();
  for (const event of events) {
    const id = event.id.toLowerCase();
    if (wanted.has(id)) verified.set(id, verified.has(id) ? null : event);
  }
  return verified;
}

async function access(runtime: FeedbackRuntime, eventId: string, userId: string, report: boolean) {
  try {
    const actor = await (report ? manager : viewer)(runtime, eventId, userId);
    const event = (await eventWindows(runtime, [eventId])).get(eventId);
    if (report && event?.status === "draft") return { endsAt: null, members: [] };
    if (event?.status !== "published") throw new AppError("not_found", "活动不存在");
    if (!report && !actor.participant)
      throw new AppError("forbidden", "活动评价只供参加者填写，主办方可看活动统计");
    const { members } = await runtime.signups.roster({ event_id: eventId });
    return { endsAt: event.ends_at, members: members.filter((entry) => entry.role === "member") };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法确认活动和入场资格，请稍后重试");
  }
}

export async function participant(runtime: FeedbackRuntime, eventId: string, userId: string) {
  const { endsAt, members } = await access(runtime, eventId, userId, false);
  const found = members.filter((entry) => entry.id.toLowerCase() === userId);
  if (!found.length) throw new AppError("not_found", "请确认本场入场资格后再试");
  const admissionId = found[0]?.admission_id;
  if (found.length !== 1 || !admissionId)
    throw new AppError("conflict", "暂时无法确认本次入场，请刷新后重试");
  return { endsAt, admissionId: admissionId.toLowerCase(), eventId, userId };
}

export async function audience(runtime: FeedbackRuntime, eventId: string, userId: string) {
  const { endsAt, members } = await access(runtime, eventId, userId, true);
  if (stateAt(endsAt, runtime.clock()) === "upcoming") return null;
  return new Set(members.map((person) => person.id.toLowerCase())).size;
}
