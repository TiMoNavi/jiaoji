import { api } from "@jiaoji/api-client";
import type { EventSummary, EventInfo, OwnedEvent, PublicEvent } from "@jiaoji/schema";
import { eventPhase } from "@jiaoji/web-kit/lib/session";
import { waiting } from "./invitation-state";

export type PosterInfo = EventInfo & {
  posterId?: string;
  joinPolicy?: PublicEvent["join_policy"];
  cancelledRole?: EventSummary["role"];
};
export type PosterMap = Record<string, PosterInfo | null>;

export function posterAction(item: EventSummary, phase = eventPhase(item)) {
  if (item.status === "cancelled")
    return item.role === "organizer" ? "查看与导出名单" : "查看取消说明";
  if (item.role === "organizer") return "管理活动";
  if (waiting(item.state) && phase !== "ended") return "查看进度";
  return item.state === "active" ? "进入活动" : "查看活动";
}

// 列表可能先把兼任管理员的参加者归入主办，取消后要按最新的本人身份决定是否显示导出。
export function itemForPoster(item: EventSummary, info?: PosterInfo | null): EventSummary {
  return info?.cancelledRole ? { ...item, status: "cancelled", role: info.cancelledRole } : item;
}

export async function readPoster(
  item: EventSummary,
  cancel: AbortSignal,
): Promise<PosterInfo | undefined> {
  if (item.status === "cancelled" || (item.role === "member" && item.state === "removed")) return;
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(15_000)]);
  let event: PublicEvent | OwnedEvent;
  if (item.status === "published" && item.code) {
    event = await api<PublicEvent>(
      "/invites/" + encodeURIComponent(item.code),
      "GET",
      undefined,
      signal,
    );
  } else if (item.role === "organizer") {
    event = await api<OwnedEvent>(
      "/events/" + encodeURIComponent(item.id),
      "GET",
      undefined,
      signal,
    );
  } else return;
  if (!event?.info || !event.settings) throw new Error("海报资料不完整，请重试");
  if (event.status === "cancelled") {
    const owner =
      "viewer" in event
        ? event.viewer?.event_id === item.id && event.viewer.role === "organizer"
        : event.id === item.id && event.is_owner;
    return { ...event.info, cancelledRole: owner ? "organizer" : "member" };
  }
  return { ...event.info, posterId: event.settings.poster_id, joinPolicy: event.join_policy };
}
