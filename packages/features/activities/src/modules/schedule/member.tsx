import { CloudState } from "@jiaoji/web-kit/sky";
import { useState } from "react";
import type { ScheduleItem } from "@jiaoji/schema";
import { useAct } from "../../teams/actions";
import type { Schedule, BlockProps } from "../../activity-types";
import { displayTime } from "../../activity-state";
import { Heading } from "../../activity-controls";
import { EntryFiles, FilesNotice, useEntryFiles } from "../../activity-files";
import { handoutEntry, scheduleWithFiles } from "../../handouts";
import "../../handouts.css";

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
        <CloudState className="ac-empty">
          {onlyMine ? "还没有收藏，去全部日程点星标。" : "主办方还没有安排环节。"}
        </CloudState>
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
