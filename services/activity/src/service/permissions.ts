import type { ActivityRuntime } from "./runtime";
import type { Row, Transaction, Viewer } from "./types";
import { AppError } from "@jiaoji/server";
import type { EventGate, EventRole } from "@jiaoji/schema";

export async function readGate(runtime: Pick<ActivityRuntime, "events">, eventId: string) {
  const { events } = await runtime.events.gates({ event_ids: [eventId] });
  return events.find((one) => one.id.toLowerCase() === eventId.toLowerCase());
}

export function requirePublished(event?: EventGate) {
  if (event?.status !== "published") throw new AppError("not_found", "活动不存在");
  return event;
}

export async function publishedEvent(runtime: Pick<ActivityRuntime, "events">, eventId: string) {
  return requirePublished(await readGate(runtime, eventId));
}

export function assertBeforeEnd(deadline: number | null, now: Date) {
  if (deadline !== null && deadline <= now.getTime()) {
    throw new AppError("conflict", "活动已经结束了，需要补录请找主办方");
  }
}

export async function eventDeadline(runtime: ActivityRuntime, eventId: string) {
  return deadlineOf(await readGate(runtime, eventId));
}

export function deadlineOf(gate?: EventGate) {
  const event = requirePublished(gate);
  const deadline = event.ends_at === null ? null : Date.parse(event.ends_at);
  if (deadline !== null && !Number.isFinite(deadline)) {
    throw new AppError("conflict", "暂时无法确认活动结束时间，请刷新后重试");
  }
  return deadline;
}

export function assertOpen(
  row: Row,
  actor: Viewer,
  rule: { onsite?: boolean; whenClosed?: "nobody" | "managers" },
) {
  if (row.open) return;
  if (rule.whenClosed !== "nobody" && actor.role === "organizer") return;
  if (!rule.whenClosed && rule.onsite && actor.onsite) return;
  throw new AppError("conflict", `“${row.title}”已经关闭了`);
}

/** 只有同进程的报名模块会收到事务句柄。不是本场的人，一律当作活动不存在。 */
export async function viewer(
  runtime: Pick<ActivityRuntime, "signups">,
  eventId: string,
  userId: string,
  tx?: Transaction,
): Promise<Viewer> {
  const { signups } = runtime;
  const input = { event_id: eventId, user_id: userId };
  const { standing } = tx ? await signups.standing(input, tx) : await signups.standing(input);
  if (!standing) throw new AppError("not_found", "活动不存在");
  return { userId, ...standing };
}

export async function manager(
  runtime: Pick<ActivityRuntime, "signups">,
  eventId: string,
  userId: string,
) {
  const who = await viewer(runtime, eventId, userId);
  if (who.role !== "organizer") throw new AppError("forbidden", "只有主办方能做这个操作");
  return who;
}

/** 这个人能不能做这个操作或查询 */
export const permits = (rule: { roles: EventRole[]; onsite?: boolean }, actor: Viewer) =>
  rule.roles.includes(actor.role) ||
  (actor.participant && rule.roles.includes("member")) ||
  Boolean(rule.onsite && actor.onsite);

export const notFound = () => new AppError("not_found", "没有这个板块");
