import { blockDefinition, type ActivityView } from "@jiaoji/schema";
import type { Checkin } from "../../activity-types";
import { useNow } from "../../manage/commands";
import { deskFor, schedulesFor } from "../../manage/model";
import { RotatingQr } from "../../manage/qr";
import { sessionInfo } from "./settings";
import { signedCount } from "./view";

/** 名单确认不代表可投屏。仅为提供到场名单且允许成员扫码的入口展示二维码。 */
export function projectsAttendance(activity?: ActivityView): activity is Checkin {
  if (!activity || !deskFor(activity.kind)) return false;
  const block = blockDefinition(activity.kind);
  return (
    block.provides.includes("attendees") &&
    !!block.actions.scan?.includes("member") &&
    "checked_in_at" in activity.data &&
    "item_id" in activity.config
  );
}

type Props = {
  eventId: string;
  code?: string | null;
  title?: string;
  end?: string | null;
  activity: Checkin;
  items: ActivityView[];
};

export function Projection({ eventId, code, title, end, activity, items }: Props) {
  const now = useNow();
  const ended = !!end && Date.parse(end) <= now;
  const schedules = schedulesFor(items);
  const { label, reason } = sessionInfo(activity, schedules);
  const schedule = schedules.find((item) => item.id === activity.links.sessions);
  const revision = [activity.version, schedule?.version, code].join("-");
  return (
    <div className="ec-projection">
      <div className="ec-heading">
        <small>{title || "活动现场"}</small>
        <h1>{activity.title}</h1>
        <p>{label}</p>
        <p className="act-count">
          <b>{signedCount(activity)}</b> / {activity.data.expected ?? 0} 人已签到
        </p>
      </div>
      {ended ? (
        <p role="status">活动已结束，扫码签到已关闭。</p>
      ) : !activity.open ? (
        <p role="status">签到已经关闭。</p>
      ) : reason ? (
        <p role="status">{reason}</p>
      ) : (
        <RotatingQr key={revision} eventId={eventId} activityId={activity.id} code={code ?? ""} />
      )}
    </div>
  );
}
