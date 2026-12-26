"use client";

/** 主办方管理页的“现场板块”：开各个模块、排环节、看签到和队伍、管理项目。 */
import type { ActivityKind, ActivityView } from "@jiaoji/schema";
import { useState } from "react";
import { ContestSettings } from "./activity-contest";
import { LotterySettings, TasksSettings } from "./activity-play";
import { useActivities } from "./activity-api";
import { api, errorText } from "@jiaoji/api-client";
import type { Board, Team, Schedule, Tasks, Lottery, Run } from "./activity-types";
import { ScheduleEditor } from "./manage/schedule";
import { CheckinBoard } from "./manage/checkin";
import { TeamSettings, BoardSettings } from "./manage/projects";
import { Deadline } from "./manage/time";

function useManager(eventId: string) {
  const { items, error, load } = useActivities(eventId, 10_000);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  const run: Run = async (task) => {
    setBusy(true);
    setFailure("");
    try {
      await task();
      await load();
      return true;
    } catch (reason) {
      setFailure(errorText(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { eventId, run, items, error, failure, busy };
}

function managerActions({ items, eventId, run }: ReturnType<typeof useManager>) {
  const add = (kind: ActivityKind) =>
    run(() => api(`/events/${eventId}/activities`, "POST", { kind }));
  const patch = (item: { id: string; version: number }, change: Record<string, unknown>) =>
    run(() =>
      api(`/events/${eventId}/activities/${item.id}`, "PATCH", {
        version: item.version,
        ...change,
      }),
    );
  const sources = (kind: ActivityKind) => (items ?? []).filter((item) => item.kind === kind);
  const boards = (items ?? []).filter((item): item is Board => item.kind === "board");
  const teams = (items ?? []).filter((item): item is Team => item.kind === "team");
  const schedules = (items ?? []).filter((item): item is Schedule => item.kind === "schedule");
  return { add, patch, sources, boards, teams, schedules };
}

type Manager = ReturnType<typeof useManager> & ReturnType<typeof managerActions>;

export function ActivityManager({ eventId }: { eventId: string }) {
  const state = useManager(eventId);
  const manager = { ...state, ...managerActions(state) };
  const { items, failure, error } = state;
  return (
    <section id="event-activities" className="ap-card act-manage">
      <h2>现场板块</h2>
      <p className="act-hint">按需开启。成员在活动主页的“现场”里看到。</p>
      {items?.map((item) => (
        <div key={item.id} className="act-card">
          {renderHeader(item, manager)}
          {renderSettings(item, manager)}
        </div>
      ))}
      {renderAdd(manager)}
      {(failure || error) && (
        <p role="alert" className="ev-error">
          {failure || error}
        </p>
      )}
    </section>
  );
}

function renderHeader(item: ActivityView, { busy, run, eventId }: Manager) {
  return (
    <header>
      <b>{item.title}</b>
      <span>
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() =>
            void run(() =>
              api(`/events/${eventId}/activities/${item.id}`, "PATCH", {
                version: item.version,
                open: !item.open,
              }),
            )
          }
        >
          {item.open ? "关闭" : "重新开放"}
        </button>
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`删掉“${item.title}”？里面的记录一起删掉。`)) {
              void run(() => api(`/events/${eventId}/activities/${item.id}`, "DELETE"));
            }
          }}
        >
          删除
        </button>
      </span>
    </header>
  );
}

function renderSettings(item: ActivityView, manager: Manager) {
  const { eventId, run, busy, teams, boards, schedules } = manager;
  const shared = { eventId, run, busy };
  switch (item.kind) {
    case "schedule":
      return <ScheduleEditor {...shared} activity={item} />;
    case "team":
      return <TeamSettings {...shared} activity={item} />;
    case "board":
      return <BoardSettings {...shared} activity={item} teams={teams} />;
    case "contest":
      return (
        <ContestSettings {...shared} activity={item} boards={boards}>
          {(onSave) => <Deadline value={item.config.closes_at} busy={busy} onSave={onSave} />}
        </ContestSettings>
      );
    case "tasks":
      return renderTaskSettings(item, manager);
    case "lottery":
      return renderLotterySettings(item, manager);
    default:
      return <CheckinBoard {...shared} activity={item} schedules={schedules} />;
  }
}

function renderTaskSettings(item: Tasks, { eventId, busy, run, patch }: Manager) {
  return (
    <>
      <Deadline
        value={item.config.closes_at}
        busy={busy}
        onSave={(closes_at) => void patch(item, { config: { ...item.config, closes_at } })}
      />
      <TasksSettings
        eventId={eventId}
        activity={item}
        run={run}
        busy={busy}
        onSaveConfig={(config) => void patch(item, { config })}
      />
    </>
  );
}

function renderLotterySettings(item: Lottery, { eventId, busy, run, patch, sources }: Manager) {
  return (
    <LotterySettings
      eventId={eventId}
      activity={item}
      checkins={sources("checkin")}
      taskLists={sources("tasks")}
      run={run}
      busy={busy}
      onSave={(change) => void patch(item, change)}
    />
  );
}

function renderAdd({ add, busy }: Manager) {
  return (
    <div className="act-add">
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("schedule")}>
        ＋ 日程
      </button>
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("checkin")}>
        ＋ 签到
      </button>
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("team")}>
        ＋ 组队
      </button>
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("board")}>
        ＋ 项目看板
      </button>
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("contest")}>
        ＋ 比赛
      </button>
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("tasks")}>
        ＋ 打卡任务
      </button>
      <button type="button" className="ev-ghost" disabled={busy} onClick={() => add("lottery")}>
        ＋ 抽奖
      </button>
    </div>
  );
}
