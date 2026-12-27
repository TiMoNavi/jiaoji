import { useState } from "react";
import type { ScheduleItem, CheckinSource } from "@jiaoji/schema";
import { useAct } from "./teams/actions";
import type { Schedule, Checkin, BlockProps } from "./activity-types";
import { displayTime, stageOf } from "./activity-state";
import { Heading } from "./activity-controls";
import { EntryFiles, FilesNotice, useEntryFiles } from "./activity-files";
import { handoutEntry, scheduleWithFiles } from "./handouts";
import "./handouts.css";

function statusOf(item: ScheduleItem, ended: boolean) {
  const start = Date.parse(item.starts_at);
  const finish = item.ends_at ? Date.parse(item.ends_at) : start + 3_600_000;
  const now = Date.now();
  return ended || now >= finish ? "done" : now < start ? "next" : "now";
}
function useSchedule(props: BlockProps<Schedule>) {
  const { activity, eventId, onChange, timeZone } = props;
  const [onlyMine, filter] = useState(false);
  const { favorites, conflicts = [] } = activity.data;
  const { busy, act, alert } = useAct(eventId, activity.id, onChange);
  const files = useEntryFiles(eventId, scheduleWithFiles(activity), activity.data);
  const sorted = activity.config.items
    .filter((i) => !onlyMine || favorites.includes(i.id))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const day = (iso: string) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      month: "long",
      day: "numeric",
      weekday: "short",
    }).format(new Date(iso));
  const toggle = (id: string, on: boolean) =>
    act("favorite", { item_id: id, on }, on ? "已加入我的收藏" : "已取消收藏");
  return {
    ...props,
    day,
    onlyMine,
    filter,
    favorites,
    conflicts,
    busy,
    alert,
    sorted,
    toggle,
    files,
  };
}
type ScheduleState = ReturnType<typeof useSchedule>;

export function ScheduleBlock(props: BlockProps<Schedule>) {
  const state = useSchedule(props);
  const { favorites, onlyMine, sorted, day, conflicts, alert } = state;
  return (
    <>
      <Heading
        {...props}
        status={props.ended ? "活动回顾" : "活动日程"}
        summary={`共 ${props.activity.config.items.length} 个环节 · 已收藏 ${favorites.length} 个`}
      />
      <ScheduleFilter state={state} />
      {conflicts.length > 0 && <p className="ac-warning">收藏的环节时间有重叠，已在日程里标出。</p>}
      {alert}
      <FilesNotice list={state.files} />
      {!sorted.length && (
        <p className="ac-empty">
          {onlyMine ? "还没有收藏，去全部日程点星标。" : "主办方还没有安排环节。"}
        </p>
      )}
      <ol className="ac-schedule">
        {sorted.map((item, index) => {
          const heading = day(item.starts_at),
            previous = sorted[index - 1];
          const startDay = !previous || day(previous.starts_at) !== heading;
          return (
            <li key={item.id} data-ac-target={item.id} tabIndex={-1}>
              {startDay && <h3>{heading}</h3>}
              <Session state={state} item={item} />
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Session({ state, item }: { state: ScheduleState; item: ScheduleItem }) {
  const { timeZone, conflicts, ended } = state;
  const entry = handoutEntry(state.activity, item.id);
  const details = [item.track, item.location, item.speaker].filter(Boolean);
  const status = statusOf(item, ended);
  const clock = (iso: string) => displayTime(iso, timeZone, false);
  return (
    <div className="ac-session" data-status={status}>
      <time dateTime={item.starts_at}>
        {clock(item.starts_at)}
        {item.ends_at && " – " + clock(item.ends_at)}
      </time>
      <div>
        <h4>{item.title}</h4>
        {status === "now" && (
          <span className="ac-badge" data-active="true">
            进行中
          </span>
        )}
        {status === "done" && <small>已结束</small>}
        {conflicts.includes(item.id) && <strong className="ac-overlap">与其他收藏时间重叠</strong>}
        {details.length > 0 && <p>{details.join(" · ")}</p>}
        {item.description && <p>{item.description}</p>}
      </div>
      <SaveSession state={state} item={item} />
      {entry && (
        <EntryFiles
          key={entry}
          list={state.files}
          entryId={entry}
          canUpload={false}
          timeZone={timeZone}
          heading="讲者资料"
        />
      )}
    </div>
  );
}

function SaveSession({ state, item }: { state: ScheduleState; item: ScheduleItem }) {
  const { favorites, busy, toggle } = state;
  const selected = favorites.includes(item.id);
  return (
    <button
      className="ac-star"
      type="button"
      aria-pressed={selected}
      aria-label={`收藏 ${item.title}`}
      disabled={busy}
      onClick={() => void toggle(item.id, !selected)}
    >
      {selected ? "★" : "☆"}
    </button>
  );
}

const sources: Record<CheckinSource, string> = {
  scan: "扫码签到",
  owner: "创建者补签",
  admin: "管理员补签",
  staff: "工作人员补签",
  manual: "人工补签",
};
function checkinMessage(props: BlockProps<Checkin>) {
  const { activity, ended, timeZone } = props;
  const { source, checked_in_at } = activity.data;
  if (activity.data.historical)
    return ended
      ? "仅有待核实的历史签到，如有遗漏请联系主办方。"
      : "历史签到还未核实本次入场。请重新扫码，或联系现场工作人员。";
  if (checked_in_at)
    return [displayTime(checked_in_at, timeZone), source ? sources[source] : "已签到"].join(" · ");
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

function ScheduleFilter({ state: { onlyMine, filter } }: { state: ScheduleState }) {
  return (
    <div className="ac-tabs" role="group" aria-label="筛选日程">
      <button type="button" aria-pressed={!onlyMine} onClick={() => filter(false)}>
        全部日程
      </button>
      <button type="button" aria-pressed={onlyMine} onClick={() => filter(true)}>
        我的收藏
      </button>
    </div>
  );
}

function checkinSession(activity: Checkin, items: BlockProps<Checkin>["items"]) {
  const schedule = items.find(
    (item): item is Schedule =>
      item.kind === "schedule" && item.id === activity.links.sessions && item.open,
  );
  const related = schedule?.config.items.find((item) => item.id === activity.config.item_id);
  return related;
}
