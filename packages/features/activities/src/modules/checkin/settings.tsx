import type { Checkin, Run, Schedule } from "../../activity-types";
import { type EventClock, stamp } from "../../manage/clock";
import { StaffDesk } from "../../manage/desk";
import { signedCount } from "./view";
import { sessionPatch, statusOf } from "../../manage/model";
import { patchActivity } from "../../manage/network";
import { useState } from "react";

type CheckinProps = {
  eventId: string;
  activity: Checkin;
  schedules: Schedule[];
  clock: EventClock;
  run: Run;
  busy: boolean;
};

export function sessionInfo(gate: Checkin, schedules: Schedule[], zone?: string) {
  if (!gate.links.sessions && !gate.config.item_id)
    return { label: gate.data.session_label ?? "整场活动", reason: "" };
  const schedule = schedules.find((s) => s.id === gate.links.sessions);
  const item = schedule?.config.items.find((s) => s.id === gate.config.item_id);
  if (!schedule || !item)
    return { label: "尚未选择场次", reason: "请先在日程添加环节，再选择签到场次。" };
  const label = [item.track, item.title, item.location, zone && stamp(item.starts_at, zone)]
    .filter(Boolean)
    .join(" · ");
  return { label, reason: schedule.open ? "" : "关联的日程已关闭，请重新开放日程。" };
}

function SessionSelector({ activity, eventId, busy, run, schedules, clock }: CheckinProps) {
  const current = activity.links.sessions
    ? activity.links.sessions + ":" + (activity.config.item_id ?? "")
    : "";
  const occupied = !!activity.data.present?.length;
  const choose = (value: string) =>
    run(() => patchActivity(eventId, activity, sessionPatch(activity, value)));
  return (
    <>
      <label>
        签到场次
        <select
          value={current}
          disabled={busy || occupied}
          onChange={(e) => void choose(e.target.value)}
        >
          {current && !activity.config.item_id && (
            <option disabled value={current}>
              请选择日程环节
            </option>
          )}
          <option value="">整场活动</option>
          {schedules.map((schedule) => (
            <ScheduleGroup key={schedule.id} schedule={schedule} zone={clock.zone} />
          ))}
        </select>
      </label>
      <small>
        {occupied
          ? "已有签到记录。其他环节请另开签到板块。"
          : "分场分别记名。开放时间需另设，切换时段不会提前开放。"}
      </small>
    </>
  );
}

export function CheckinBoard(props: CheckinProps) {
  const { activity, schedules, eventId, clock } = props;
  const { label, reason } = sessionInfo(activity, schedules, clock.zone);
  const live = statusOf(activity, clock) === "已开放" && !reason;
  const [show, setShow] = useState(false);
  const count = signedCount(activity);
  return (
    <>
      <SessionSelector {...props} />
      <div className="ec-stat">
        <span>{label}</span>
        <strong>
          {count} / {activity.data.expected ?? 0} 人已签到
        </strong>
      </div>
      {reason && <p className="ec-note">{reason}</p>}
      <div className="act-add">
        {live && (
          <a className="ev-primary" href={`/organizer/${eventId}/checkin/${activity.id}`}>
            打开签到大屏
          </a>
        )}
        {!clock.draft && (!activity.links.sessions || !!activity.config.item_id) && (
          <button
            type="button"
            className="ev-ghost"
            aria-expanded={show}
            onClick={() => setShow(!show)}
          >
            {show ? "收起名单" : "名单和补签"}
          </button>
        )}
      </div>
      {clock.draft && <p className="act-hint">完成设置并发布活动后，可投屏签到或补签。</p>}
      {show && <StaffDesk {...props} manager />}
    </>
  );
}

function ScheduleGroup({ schedule, zone }: { schedule: Schedule; zone: string }) {
  return (
    <optgroup label={schedule.title + (schedule.open ? "" : " · 已关闭")}>
      {schedule.config.items.map((item) => (
        <option key={item.id} disabled={!schedule.open} value={schedule.id + ":" + item.id}>
          {[stamp(item.starts_at, zone), item.track, item.title, item.location]
            .filter(Boolean)
            .join(" · ")}
        </option>
      ))}
    </optgroup>
  );
}
