import type { OwnedEvent, PublicEvent } from "@jiaoji/schema";

export { Poster, type PosterProps } from "@jiaoji/web-kit/poster";

export function invitationPoster(event: OwnedEvent | PublicEvent, url: string | null) {
  return {
    eventId: "id" in event ? event.id : undefined,
    posterId: event.settings.poster_id,
    info: event.info,
    joinPolicy: event.join_policy,
    code: event.code,
    url,
  };
}
