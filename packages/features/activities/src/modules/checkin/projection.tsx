import { CloudState, Island, PropIcon, blockProp, skyStyle } from "@jiaoji/web-kit/sky";
import { blockDefinition, type EventArtwork, type ActivityView } from "@jiaoji/schema";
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
  art?: EventArtwork;
  items: ActivityView[];
};

export function Projection({ eventId, code, title, end, activity, items, art }: Props) {
  const now = useNow();
  const ended = !!end && Date.parse(end) <= now;
  // 分场签到可能直接沿用日程标题。公开投屏须在渲染标题、人数和二维码前核对原来源。
  const schedules = schedulesFor(items).filter((item) => item.open);
  const { label, reason } = sessionInfo(activity, schedules);
  if (reason) return <CloudState role="status">签到投影已暂停，请联系现场工作人员。</CloudState>;
  const schedule = schedules.find((item) => item.id === activity.links.sessions);
  const revision = [activity.version, schedule?.version, code].join("-");
  return (
    <div className="ec-projection sky-surface" style={art && skyStyle(art)}>
      <div className="ec-heading">
        {art ? (
          <Island art={art} eager className="sky-float" />
        ) : (
          <PropIcon name={blockProp(activity.kind)} className="sky-float" />
        )}
        <small>{title || "活动现场"}</small>
        <h1>{activity.title}</h1>
        <p>{label}</p>
        <p className="act-count">
          <b>{signedCount(activity)}</b> / {activity.data.expected ?? 0} 人已签到
        </p>
      </div>
      {ended ? (
        <CloudState role="status">活动已结束，扫码签到已关闭。</CloudState>
      ) : !activity.open ? (
        <CloudState role="status">签到已经关闭。</CloudState>
      ) : (
        <RotatingQr key={revision} eventId={eventId} activityId={activity.id} code={code ?? ""} />
      )}
    </div>
  );
}
