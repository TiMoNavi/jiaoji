import type { Checkin, BlockProps } from "../../activity-types";
import { displayTime, stageOf } from "../../activity-state";
import { Heading } from "../../activity-controls";
import { schedulesFor } from "../../manage/model";
import { checkinSource } from "./receipt";

function checkinMessage(props: BlockProps<Checkin>) {
  const { activity, ended, timeZone } = props;
  const { source, checked_in_at } = activity.data;
  if (activity.data.historical)
    return ended
      ? "仅有待核实的历史签到，如有遗漏请联系主办方。"
      : "历史签到还未核实本次入场。请重新扫码，或联系现场工作人员。";
  if (checked_in_at)
    return [displayTime(checked_in_at, timeZone), source ? checkinSource(source) : "已签到"].join(
      " · ",
    );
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

export function CheckinBlock(props: BlockProps<Checkin>) {
  const { activity, items, ended, onsite, eventId, code } = props;
  const related = checkinSession(activity, items);
  const checked = !!activity.data.checked_in_at && !activity.data.historical;
  const active = stageOf(activity, ended) === "active";
  const screen = `/organizer/${eventId}/checkin/${activity.id}?code=${encodeURIComponent(code)}`;
  return (
    <>
      <Heading
        {...props}
        status={checked ? "已签到" : active ? "待签到" : undefined}
        summary={checkinMessage(props)}
      />
      {!related && activity.data.session_label && <p>{activity.data.session_label}</p>}
      {related && (
        <div className="ac-card">
          <h3>{related.title}</h3>
          <p>
            {[displayTime(related.starts_at, props.timeZone), related.track, related.location]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}
      <CheckinReference value={activity.data.checkin_ref} />
      <div className="ac-actions">
        {!checked && active && (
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
    </>
  );
}

function checkinSession(activity: Checkin, items: BlockProps<Checkin>["items"]) {
  const source = schedulesFor(items).find(
    (item) => item.id === activity.links.sessions && item.open,
  );
  return source?.config.items.find((item) => item.id === activity.config.item_id);
}
