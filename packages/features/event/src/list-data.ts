import { api } from "@jiaoji/api-client";
import type { EventSummary, EventInfo, OwnedEvent, PublicEvent } from "@jiaoji/schema";

export type PosterInfo = EventInfo & { posterId?: string };
export type PosterMap = Record<string, PosterInfo | null>;

export function posterAction(item: EventSummary) {
  if (item.role === "organizer") return "管理活动";
  if (item.state === "pending") return "查看进度";
  return item.state === "active" ? "进入活动" : "查看活动";
}

export async function readPoster(
  item: EventSummary,
  cancel: AbortSignal,
): Promise<PosterInfo | undefined> {
  if (item.role === "member" && item.state === "removed") return;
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
  return { ...event.info, posterId: event.settings.poster_id };
}
