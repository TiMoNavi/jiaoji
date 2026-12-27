"use client";

/** 活动主页的“现场”页：成员看日程、收藏环节、看自己的签到状态。 */
import type { ActivityKind, ActivityView, ScheduleItem } from "@jiaoji/schema";
import { useState } from "react";
import { activityAction, clockText, dayText, useActivities } from "./activity-api";
import { ContestBlock } from "./activity-contest";
import { LotteryBlock, TasksBlock } from "./activity-play";
import { BoardBlock, TeamBlock } from "./activity-teams";
import { errorText } from "@jiaoji/api-client";
import type { Schedule, Checkin } from "./activity-types";

type PanelContext = {
  eventId: string;
  code: string;
  onsite: boolean;
  playAs: string;
  load: () => Promise<unknown>;
};

type PanelProps = {
  eventId: string;
  code: string;
  kind?: ActivityKind;
  preferredId?: string;
};

export function ActivityPanel({ eventId, code, kind, preferredId }: PanelProps) {
  const { items, role, participant, onsite, error, load } = useActivities(eventId, 30_000);
  // 管理员也是参加者，打卡和抽奖按成员显示
  const playAs = participant ? "member" : role;
  if (!items) {
    return error ? (
      <p role="alert" className="ev-error">
        {error}{" "}
        <button type="button" onClick={() => void load()}>
          重试
        </button>
      </p>
    ) : (
      <p role="status">正在加载…</p>
    );
  }
  const matching = items.filter((item) => !kind || item.kind === kind);
  if (preferredId)
    matching.sort((a, b) => Number(b.id === preferredId) - Number(a.id === preferredId));
  if (matching.length === 0 && kind)
    return <p role="status">这个板块目前没有开放，返回主页查看其他安排。</p>;
  if (matching.length === 0) return <p className="act-empty">主办方还没有开启现场板块。</p>;
  return (
    <div className="act-list">
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => void load()}>
            重试
          </button>
        </p>
      )}
      {matching.map((item) => renderActivity(item, { eventId, code, onsite, playAs, load }))}
    </div>
  );
}

function renderActivity(item: ActivityView, context: PanelContext) {
  const { eventId, load, playAs } = context;
  const shared = { eventId, onChange: load };
  if (item.kind === "schedule") {
    return <ScheduleBlock key={item.id} {...shared} activity={item} />;
  }
  if (item.kind === "team") return <TeamBlock key={item.id} {...shared} activity={item} />;
  if (item.kind === "board") return <BoardBlock key={item.id} {...shared} activity={item} />;
  if (item.kind === "contest") {
    return <ContestBlock key={item.id} {...shared} activity={item} />;
  }
  if (item.kind === "tasks") {
    return <TasksBlock key={item.id} {...shared} activity={item} role={playAs} />;
  }
  if (item.kind === "lottery") {
    return <LotteryBlock key={item.id} activity={item} role={playAs} />;
  }
  return renderCheckin(item, context);
}

function renderCheckin(item: Checkin, { eventId, code, onsite }: PanelContext) {
  return (
    <div key={item.id} className="act-card">
      <h2>{item.title}</h2>
      <p>
        {item.data.checked_in_at
          ? `已签到（${clockText(item.data.checked_in_at)}）`
          : item.open
            ? "还没签到。到场后用手机扫主办方屏幕上的二维码。"
            : "签到已经关闭。"}
      </p>
      {onsite && (
        <a className="ev-primary" href={`/organizer/${eventId}/checkin/${item.id}?code=${code}`}>
          打开签到大屏
        </a>
      )}
    </div>
  );
}

/** 正在进行的环节；没有结束时间的按开始后一小时算 */
function statusOf(item: ScheduleItem, now: number) {
  const start = Date.parse(item.starts_at);
  const end = item.ends_at ? Date.parse(item.ends_at) : start + 3_600_000;
  return now < start ? "next" : now < end ? "now" : "done";
}

type ScheduleProps = {
  eventId: string;
  activity: Schedule;
  onChange: () => Promise<unknown>;
};

function useSchedule({ eventId, activity, onChange }: ScheduleProps) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const now = Date.now();
  const sorted = [...activity.config.items].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );

  async function toggle(item: ScheduleItem, on: boolean) {
    setBusy(item.id);
    setError("");
    try {
      await activityAction(eventId, activity.id, "favorite", { item_id: item.id, on });
      await onChange();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
    }
  }
  return { busy, error, now, sorted, toggle };
}

function ScheduleBlock(props: ScheduleProps) {
  const { activity } = props;
  const schedule = useSchedule(props);
  const { sorted, error } = schedule;
  let day = "";
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      {sorted.length === 0 && <p>还没有排环节。</p>}
      <ol className="act-schedule">
        {sorted.map((item) => {
          const heading = dayText(item.starts_at);
          const showDay = heading !== day;
          day = heading;
          return renderSession(item, showDay ? heading : null, activity, schedule);
        })}
      </ol>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </div>
  );
}

function renderSession(
  item: ScheduleItem,
  heading: string | null,
  activity: Schedule,
  { now, busy, toggle }: ReturnType<typeof useSchedule>,
) {
  const status = statusOf(item, now);
  const favorite = activity.data.favorites.includes(item.id);
  const meta = [item.track, item.location, item.speaker].filter(Boolean).join(" · ");
  return (
    <li key={item.id} data-status={status}>
      {heading !== null && <h3>{heading}</h3>}
      <div className="act-row">
        <time>
          {clockText(item.starts_at)}
          {item.ends_at && `–${clockText(item.ends_at)}`}
        </time>
        <div>
          <b>
            {item.title}
            {status === "now" && <em>进行中</em>}
          </b>
          {meta && <small>{meta}</small>}
          {item.description && <p>{item.description}</p>}
        </div>
        <button
          type="button"
          className="act-star"
          aria-pressed={favorite}
          aria-label={`收藏 ${item.title}`}
          disabled={busy === item.id || !activity.open}
          onClick={() => void toggle(item, !favorite)}
        >
          {favorite ? "★" : "☆"}
        </button>
      </div>
    </li>
  );
}
