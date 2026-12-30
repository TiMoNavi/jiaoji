import type { EventContext } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ServiceOptions } from "./types";
import type { ProfileRuntime } from "./runtime";

export interface InterviewEvent {
  userId: string;
  event: EventContext | null;
  admissionId?: string;
}

function unavailable() {
  return new AppError("unavailable", "暂时无法核对本场活动，请稍后重试");
}

/** 只信报名服务核实的当次入场。旧服务缺少核验结果时不能把普通身份当作凭据。 */
export async function verifiedEvent(
  signups: ServiceOptions["signups"],
  userId: string,
  eventId: string,
) {
  if (!signups?.standing) throw unavailable();
  const request = { user_id: userId, event_id: eventId.toLowerCase(), verify_event: true as const };
  const { standing } = await signups.standing(request).catch(() => {
    throw unavailable();
  });
  const event = standing?.event;
  if (
    !event?.admission_id ||
    event.id.toLowerCase() !== request.event_id ||
    event.entrances?.profile === false
  )
    return null;
  return { id: request.event_id, ended: event.ended, admission_id: event.admission_id };
}

/** 获取资料或读取草稿之后再核准当次入场。只在本地事务外调用。 */
export async function confirmSelection(runtime: ProfileRuntime, selection = runtime.selection) {
  if (!selection?.event || !selection.admissionId) return;
  const current = await verifiedEvent(
    runtime.options.signups,
    selection.userId,
    selection.event.id,
  );
  if (!current || current.ended || current.admission_id !== selection.admissionId)
    throw new AppError("forbidden", "本场画像入口或入场资格已变化，请回活动重新打开");
}

export async function selectedEvent(
  runtime: ProfileRuntime,
  userId: string,
  eventId: string,
  explicit: boolean,
  admissionId?: string,
): Promise<InterviewEvent> {
  const { options } = runtime;
  const general = { userId, event: null };
  if (!options.eventContext && !explicit) return general;
  const check = explicit || !!options.signups;
  const entry = check ? await verifiedEvent(options.signups, userId, eventId) : null;
  if (check && !entry) {
    if (explicit) throw new AppError("forbidden", "请确认已入场且本场开放画像，再回活动重新打开");
    return general;
  }
  // 先核对对话原来的入场编号，不能让退场重进的旧对话借“已结束”转成通用访谈。
  if (admissionId && entry?.admission_id !== admissionId)
    throw new AppError("forbidden", "访谈所属活动或入场资格已变化，请重新打开画像");
  if (entry?.ended) return general;
  if (!options.eventContext) throw unavailable();
  const event = await options.eventContext(eventId).catch(() => {
    throw unavailable();
  });
  if (!event || event.id.toLowerCase() !== eventId.toLowerCase()) {
    if (explicit) throw new AppError("not_found", "活动不可用，请回活动重新打开");
    return general;
  }
  if (event.ends_at && !(Date.parse(event.ends_at) > runtime.clock().getTime())) return general;
  return { userId, event, admissionId: entry?.admission_id };
}
