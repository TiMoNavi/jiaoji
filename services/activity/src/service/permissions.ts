import type { ActivityRuntime } from "./runtime";
import type { Viewer } from "./types";
import { AppError } from "@jiaoji/server";
import type { EventRole } from "@jiaoji/schema";

/** 活动结束后只留主办方补录。和身份一样，要在开事务之前问 */
export async function assertRunning(runtime: ActivityRuntime, eventId: string, actor: Viewer) {
  const { events, clock } = runtime;

  if (actor.role === "organizer") return;
  const [event] = (await events.gates({ event_ids: [eventId] })).events;
  if (event?.ends_at && Date.parse(event.ends_at) < clock().getTime()) {
    throw new AppError("conflict", "活动已经结束了，需要补录请找主办方");
  }
}

/** 不是本场的人，一律当作活动不存在。要在开事务之前问，别占着连接等别的服务 */
export async function viewer(
  runtime: Pick<ActivityRuntime, "signups">,
  eventId: string,
  userId: string,
): Promise<Viewer> {
  const { signups } = runtime;

  const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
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
