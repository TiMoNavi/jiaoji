import { Discard, useDraft } from "./commands";
import { blockDefinition, type ActivityView } from "@jiaoji/schema";
import { boundaries, fieldValue, stamp, timeConfig, type EventClock } from "./clock";
import { patchActivity } from "./network";
import type { Run } from "../activity-types";

type Props = {
  eventId: string;
  activity: ActivityView;
  busy: boolean;
  run: Run;
  clock: EventClock;
};

export function TimeWindow(props: Props) {
  const { activity, clock } = props;
  const { start, end, opening, closing } = boundaries(activity);
  if (!start && !end) return null;
  const times = [
    opening && `${stamp(opening, clock.zone)} 开放`,
    closing && `${stamp(closing, clock.zone)} 截止`,
  ].filter(Boolean);
  return (
    <details className="ec-disclosure">
      <summary>
        <strong>开放安排</strong>
        <span>{times.join(" · ") || (start ? "随板块开关开放" : "未设截止时间")}</span>
      </summary>
      <WindowEditor key={clock.zone} {...props} />
    </details>
  );
}

function useWindowForm({ eventId, activity, run, clock: { zone } }: Props) {
  const { start, end, opening, closing } = boundaries(activity);
  const { draft, change, reset, stale, changed } = useDraft({
    from: fieldValue(opening, zone),
    until: fieldValue(closing, zone),
  });
  const { from, until } = draft;
  const save = () =>
    run(async () => {
      const config = timeConfig(activity, from, until, zone);
      await patchActivity(eventId, activity, { config });
    });
  return {
    start,
    end,
    from,
    until,
    stale,
    reset,
    changed,
    save,
    setFrom: (value: string) => change({ ...draft, from: value }),
    setUntil: (value: string) => change({ ...draft, until: value }),
  };
}

function WindowEditor(props: Props) {
  const { start, end, from, until, setFrom, setUntil, stale, reset, changed, save } =
    useWindowForm(props);
  const {
    activity,
    busy,
    clock: { zone },
  } = props;
  return (
    <form
      className="ec-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!stale && changed) void save();
      }}
    >
      <p className="act-hint">按活动时区（{zone}）填写。留空不另设限制，切换时段不会提前开放。</p>
      {blockDefinition(activity.kind).home.checkInDesk && (
        <small>修改开放时间后，旧的签到码或打卡口令会失效。</small>
      )}
      <div className="act-form">
        {start && <TimeField label="开放时间" value={from} set={setFrom} busy={busy} />}
        {end && <TimeField label="截止时间" value={until} set={setUntil} busy={busy} />}
      </div>
      <div className="act-add">
        <button className="ev-primary" type="submit" disabled={busy || !changed || stale}>
          保存时间
        </button>
        {changed && <Discard stale={stale} reset={reset} />}
      </div>
    </form>
  );
}

function TimeField({
  label,
  value,
  set,
  busy,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  busy: boolean;
}) {
  return (
    <div className="act-link">
      <label>
        {label}
        <input
          type="datetime-local"
          disabled={busy}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {value && (
        <button type="button" className="ap-link" disabled={busy} onClick={() => set("")}>
          清空{label}
        </button>
      )}
    </div>
  );
}
