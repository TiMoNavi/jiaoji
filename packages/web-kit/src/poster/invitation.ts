import type { EventInfo } from "@jiaoji/schema";
import { describeTime } from "../event/format";
import { posterText, type PosterSource } from "./model";
import { truncate, wrapText } from "./text-layout";

export interface PosterProps {
  id: string;
  info: EventInfo;
  eventId?: string;
  posterId?: string;
  preview?: string | null;
  code: string | null;
  url: string | null;
}

function backgroundImage({ preview, posterId, eventId, code }: PosterProps) {
  if (preview !== undefined) return preview;
  if (!posterId) return null;
  return code
    ? `/api/invites/${code}/poster/${posterId}`
    : `/api/events/${eventId}/poster/${posterId}`;
}

export function invitationSource(props: PosterProps): PosterSource {
  const { info, code, url } = props;
  const time = describeTime(info.starts_at, info.ends_at);
  const [place = "地点待定", ...floor] = wrapText(posterText(info.location), 14.4, 132, 2);
  const facts = [
    info.capacity ? `限 ${info.capacity} 人` : "",
    truncate(posterText(info.fee), 10.4, 70),
  ].filter(Boolean);
  return {
    host: "event",
    values: {
      title: info.title,
      organizer_name: info.organizer_name,
      subtitle: info.subtitle,
      description: info.description,
      date: time.date,
      time: time.hours ? `${time.year.slice(0, 4)} · ${time.hours}` : time.year,
      place,
      floor: floor.join(""),
      details: ["邀请码", ...facts].join(" · "),
      code: code ?? "······",
    },
    lists: { keywords: info.keywords },
    links: { invite: url },
    background: backgroundImage(props),
  };
}
