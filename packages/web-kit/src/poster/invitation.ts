import type { EventArtwork, EventInfo, JoinPolicy } from "@jiaoji/schema";
import { describeTime } from "../event/format";
import { posterBackgroundPath, posterText, type PosterSource } from "./model";
import { truncate, wrapText } from "./text-layout";

export interface PosterProps {
  id: string;
  info: EventInfo;
  joinPolicy?: JoinPolicy;
  eventId?: string;
  posterId?: string;
  artwork?: EventArtwork;
  preview?: string | null;
  code: string | null;
  url: string | null;
}

export function invitationBackground({
  preview,
  posterId,
  eventId,
  code,
}: Pick<PosterProps, "preview" | "posterId" | "eventId" | "code">) {
  if (preview !== undefined) return preview;
  if (!posterId) return null;
  return posterBackgroundPath(
    code ? `/api/invites/${code}/poster/${posterId}` : `/api/events/${eventId}/poster/${posterId}`,
  );
}

function printedTime(info: EventInfo) {
  if (info.time_pending) return { date: "时间待定", time: "" };
  if (info.untimed) return { date: "不设时间", time: "由主办方手动推进" };
  const time = describeTime(info.starts_at, info.ends_at);
  return {
    date: time.date,
    time: time.hours ? `${time.year.slice(0, 4)} · ${time.hours}` : time.year,
  };
}

export function invitationSource(props: PosterProps): PosterSource {
  const { info, code, url } = props;
  const [place = "地点待定", ...floor] = wrapText(posterText(info.location), 14.4, 132, 2);
  const facts = [
    props.joinPolicy !== "roster" && info.capacity ? `限 ${info.capacity} 人` : "",
    truncate(posterText(info.fee), 10.4, 70),
  ].filter(Boolean);
  return {
    host: "event",
    values: {
      title: info.title,
      organizer_name: info.organizer_name,
      subtitle: info.subtitle,
      description: info.description,
      ...printedTime(info),
      place,
      floor: floor.join(""),
      details: ["邀请码", ...facts].join(" · "),
      code: code ?? "······",
    },
    lists: { keywords: info.keywords },
    links: { invite: url },
    background: invitationBackground(props),
    artwork: props.artwork,
  };
}
