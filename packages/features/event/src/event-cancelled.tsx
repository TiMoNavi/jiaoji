import "./cancelled.css";
import { Cloud } from "@jiaoji/web-kit/sky";
import type { EventCancellation } from "@jiaoji/schema";
import { ParticipationNews } from "./member/news/participation";

type CancellationProps = {
  title: string;
  cancellation?: EventCancellation;
  eventId?: string;
  code?: string;
  owner?: boolean;
};

export function CancelledEvent({ title, cancellation, eventId, code, owner }: CancellationProps) {
  return (
    <main className="ev ev-empty ev-cancelled sky-surface" style={{ overflowWrap: "anywhere" }}>
      <Cloud pose="sleep" className="sky-float" eager />
      <h1 className="ev-empty-title">活动已取消</h1>
      <p>{title}</p>
      {cancellation?.reason && (
        <p style={{ maxWidth: "34em", whiteSpace: "pre-wrap" }}>取消原因 · {cancellation.reason}</p>
      )}
      {eventId && (
        <ParticipationNews eventId={eventId} eventHref={code ? "/e/" + code : undefined} />
      )}
      {owner && eventId && (
        <a className="ev-ghost" href={"/organizer/" + eventId + "#event-report"}>
          查看或导出名单
        </a>
      )}
      <a className="ev-ghost" href="/events">
        查看我的活动
      </a>
    </main>
  );
}
