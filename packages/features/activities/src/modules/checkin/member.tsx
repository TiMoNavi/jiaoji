import type { Checkin, BlockProps } from "../../activity-types";
import { displayTime, stageOf } from "../../activity-state";
import { Heading } from "../../activity-controls";
import { schedulesFor } from "../../manage/model";
import { attendance } from "./receipt";
import { Success } from "./success";

function checkinMessage(props: BlockProps<Checkin>) {
  const { activity, ended } = props;
  if (activity.data.historical)
    return ended
      ? "仅有待核实的历史签到，如有遗漏请联系主办方。"
      : "历史签到还未核实本次入场。请重新扫码，或联系现场工作人员。";
  if (activity.data.checked_in_at) return "暂时无法核对签到时间，请刷新后重试。";
  if (ended) return "本场没有签到记录。如有遗漏，请联系工作人员。";
  if (stageOf(activity, ended) === "upcoming") return "还没到签到时间，开放后再扫现场二维码。";
  return "请用手机扫主办方屏幕上的二维码。若二维码已过期，请扫最新的一个。";
}
function CheckinReference({ value }: { value?: string }) {
  if (!value) return null;
  return (
    <div className="ac-card">
      <strong>我的核对号 {value}</strong>
      <small>补签时请向工作人员出示。只用来区分同名者，不能验证身份。</small>
    </div>
  );
}

function roomFor({ activity, items, timeZone }: BlockProps<Checkin>) {
  const source = schedulesFor(items).find(
    (item) => item.id === activity.links.sessions && item.open,
  );
  const room = source?.config.items.find((item) => item.id === activity.config.item_id);
  const details = room
    ? [displayTime(room.starts_at, timeZone), room.track, room.location].filter(Boolean).join(" · ")
    : undefined;
  return { session: room?.title ?? activity.data.session_label, details };
}

export function CheckinBlock(props: BlockProps<Checkin>) {
  const { activity, ended, onsite, eventId, code, timeZone } = props;
  const { session, details } = roomFor(props);
  const record = attendance(activity);
  const active = stageOf(activity, ended) === "active";
  const screen = `/organizer/${eventId}/checkin/${activity.id}?code=${encodeURIComponent(code)}`;
  return (
    <>
      {record ? (
        <Success record={{ ...record, session }} code={code} zone={timeZone} details={details} />
      ) : (
        <>
          <Heading
            {...props}
            status={active ? "待签到" : undefined}
            summary={checkinMessage(props)}
          />
          <Room session={session} details={details} />
          <CheckinReference value={activity.data.checkin_ref} />
        </>
      )}
      {(onsite || (!record && active)) && (
        <div className="ac-actions">
          {!record && active && (
            <button type="button" className="ac-secondary" onClick={() => void props.onChange()}>
              刷新签到状态
            </button>
          )}
          {onsite && (
            <a className="ac-link" href={screen}>
              打开签到大屏
            </a>
          )}
        </div>
      )}
    </>
  );
}

function Room({ session, details }: ReturnType<typeof roomFor>) {
  if (!details) return session ? <p>{session}</p> : null;
  return (
    <div className="ac-card">
      <h3>{session}</h3>
      <p>{details}</p>
    </div>
  );
}
