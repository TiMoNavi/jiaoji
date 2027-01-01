import { artworkFor, type OwnedEvent, type PublicEvent } from "@jiaoji/schema";

export { Poster, type PosterProps } from "@jiaoji/web-kit/poster";

export function invitationPoster(event: OwnedEvent | PublicEvent, url: string | null) {
  return {
    eventId: "id" in event ? event.id : undefined,
    posterId: event.settings.poster_id,
    artwork:
      event.settings.artwork ??
      (event.status === "draft" && "id" in event ? artworkFor(event.template_id) : undefined),
    info: event.info,
    joinPolicy: event.join_policy,
    code: event.code,
    url,
  };
}
