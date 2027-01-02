import type { EventMember } from "@jiaoji/schema";
import { useState, useEffect } from "react";
import { clockText, activityAction } from "../activity-api";
import { api } from "@jiaoji/api-client";
import type { Run, Schedule, Checkin } from "../activity-types";

type CheckinProps = {
  eventId: string;
  activity: Checkin;
  schedules: Schedule[];
  run: Run;
  busy: boolean;
};
function useCheckinBoard(props: CheckinProps) {
  const { activity, eventId, schedules, run } = props;
  const [members, setMembers] = useState<EventMember[]>([]);
  const present = new Map((activity.data.present ?? []).map((entry) => [entry.user_id, entry]));
  const [showList, setShowList] = useState(false);

  useEffect(() => {
    if (!showList) return;
    api<{ items: EventMember[] }>(`/events/${eventId}/members`).then(
      (list) => setMembers(list.items.filter((m) => m.role === "member" && m.state === "active")),
      () => setMembers([]),
    );
  }, [eventId, showList, activity.data.expected]);

  const source = schedules.find((item) => item.id === activity.links.sessions);
  const current = activity.config.item_id ? `${source?.id}:${activity.config.item_id}` : "";
  const choose = (value: string) => {
    const [schedule, item] = value.split(":");
    return run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        links: value ? { sessions: schedule } : {},
        config: { item_id: item ?? null },
      }),
    );
  };
  return { props, members, present, showList, setShowList, current, choose };
}
type CheckinState = ReturnType<typeof useCheckinBoard>;

function renderSessionSelector({ props: { schedules, busy }, current, choose }: CheckinState) {
  return (
    <label className="act-link">
      <span>用于哪个环节</span>
      <select value={current} disabled={busy} onChange={(e) => void choose(e.target.value)}>
        <option value="">整场活动</option>
        {schedules.map((schedule) =>
          schedule.config.items.map((item) => (
            <option key={item.id} value={`${schedule.id}:${item.id}`}>
              {item.title}
            </option>
          )),
        )}
      </select>
    </label>
  );
}

function renderAttendance(
  member: EventMember,
  { props: { busy, run, activity, eventId }, present }: CheckinState,
) {
  const entry = present.get(member.user_id);
  return (
    <li key={member.user_id}>
      <span>
        {member.display_name}
        {entry && (
          <small>
            （{clockText(entry.at)}
            {entry.by === "organizer" ? " 补签" : ""}）
          </small>
        )}
      </span>
      <button
        type="button"
        className="ap-link"
        disabled={busy}
        onClick={() =>
          void run(() =>
            activityAction(eventId, activity.id, "mark", {
              user_id: member.user_id,
              present: !entry,
            }),
          )
        }
      >
        {entry ? "撤销" : "补签"}
      </button>
    </li>
  );
}

export function CheckinBoard(props: CheckinProps) {
  const state = useCheckinBoard(props);
  const { activity, schedules, eventId } = props;
  const { present, showList, setShowList, members } = state;
  return (
    <>
      <p>
        已签到 <b>{present.size}</b> / {activity.data.expected ?? 0} 人
      </p>
      {schedules.some((schedule) => schedule.config.items.length > 0) &&
        renderSessionSelector(state)}
      <div className="act-add">
        <a className="ev-primary" href={`/organizer/${eventId}/checkin/${activity.id}`}>
          打开签到大屏
        </a>
        <button type="button" className="ev-ghost" onClick={() => setShowList(!showList)}>
          {showList ? "收起名单" : "名单和补签"}
        </button>
      </div>
      {showList && (
        <ul className="act-rows">
          {members.map((member) => renderAttendance(member, state))}
          {members.length === 0 && <li>还没有已入场的成员。</li>}
        </ul>
      )}
    </>
  );
}
