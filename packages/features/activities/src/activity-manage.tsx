"use client";

/** 主办方管理页的“现场板块”：开各个模块、排环节、看签到和队伍、管理项目。 */
import type { ActivityKind, ActivityView, EventMember, ScheduleItem } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { ContestSettings } from "./activity-contest";
import { LotterySettings, TasksSettings } from "./activity-play";
import { activityAction, clockText, newId, useActivities } from "./activity-api";
import { api, errorText } from "@jiaoji/api-client";

type Schedule = Extract<ActivityView, { kind: "schedule" }>;
type Checkin = Extract<ActivityView, { kind: "checkin" }>;
type Team = Extract<ActivityView, { kind: "team" }>;
type Board = Extract<ActivityView, { kind: "board" }>;
/** 做一件事、刷新列表、出错时提示 */
type Run = (task: () => Promise<unknown>) => Promise<boolean>;

export function ActivityManager({ eventId }: { eventId: string }) {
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

  return (
    <section id="event-activities" className="ap-card act-manage">
      <h2>现场板块</h2>
      <p className="act-hint">按需开启。成员在活动主页的“现场”里看到。</p>
      {items?.map((item) => (
        <div key={item.id} className="act-card">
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
          {item.kind === "schedule" ? (
            <ScheduleEditor eventId={eventId} activity={item} run={run} busy={busy} />
          ) : item.kind === "team" ? (
            <TeamSettings eventId={eventId} activity={item} run={run} busy={busy} />
          ) : item.kind === "board" ? (
            <BoardSettings eventId={eventId} activity={item} teams={teams} run={run} busy={busy} />
          ) : item.kind === "contest" ? (
            <ContestSettings
              eventId={eventId}
              activity={item}
              boards={boards}
              run={run}
              busy={busy}
            >
              {(onSave) => <Deadline value={item.config.closes_at} busy={busy} onSave={onSave} />}
            </ContestSettings>
          ) : item.kind === "tasks" ? (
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
          ) : item.kind === "lottery" ? (
            <LotterySettings
              eventId={eventId}
              activity={item}
              checkins={sources("checkin")}
              taskLists={sources("tasks")}
              run={run}
              busy={busy}
              onSave={(change) => void patch(item, change)}
            />
          ) : (
            <CheckinBoard
              eventId={eventId}
              activity={item}
              schedules={schedules}
              run={run}
              busy={busy}
            />
          )}
        </div>
      ))}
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
      {(failure || error) && (
        <p role="alert" className="ev-error">
          {failure || error}
        </p>
      )}
    </section>
  );
}

/** datetime-local 用的本地时间 */
function localValue(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
const isoValue = (local: string) => (local ? new Date(local).toISOString() : null);

const EMPTY = { title: "", starts_at: "", ends_at: "", track: "", location: "", speaker: "" };

function ScheduleEditor({
  eventId,
  activity,
  run,
  busy,
}: {
  eventId: string;
  activity: Schedule;
  run: Run;
  busy: boolean;
}) {
  const [draft, setDraft] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const items = [...activity.config.items].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
  const save = (next: ScheduleItem[]) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        config: { items: next },
      }),
    );

  function reset() {
    setDraft(EMPTY);
    setEditing(null);
  }

  async function submit() {
    const old = items.find((item) => item.id === editing);
    const item: ScheduleItem = {
      id: old?.id ?? newId(),
      title: draft.title.trim(),
      starts_at: isoValue(draft.starts_at)!,
      ends_at: isoValue(draft.ends_at),
      track: draft.track.trim(),
      location: draft.location.trim(),
      speaker: draft.speaker.trim(),
      description: old?.description ?? "",
    };
    const others = activity.config.items.filter((other) => other.id !== item.id);
    if (await save([...others, item])) reset();
  }

  const field = (name: keyof typeof EMPTY, label: string, type = "text", max = 60) => (
    <label>
      <span>{label}</span>
      <input
        type={type}
        maxLength={max}
        value={draft[name]}
        onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
      />
    </label>
  );

  return (
    <>
      <ul className="act-rows">
        {items.map((item) => (
          <li key={item.id}>
            <span>
              {new Date(item.starts_at).getMonth() + 1}/{new Date(item.starts_at).getDate()}{" "}
              {clockText(item.starts_at)} {item.title}
              {item.track && <small>（{item.track}）</small>}
            </span>
            <span>
              <button
                type="button"
                className="ap-link"
                onClick={() => {
                  setEditing(item.id);
                  setDraft({
                    title: item.title,
                    starts_at: localValue(item.starts_at),
                    ends_at: localValue(item.ends_at),
                    track: item.track,
                    location: item.location,
                    speaker: item.speaker,
                  });
                }}
              >
                改
              </button>
              <button
                type="button"
                className="ap-link"
                disabled={busy}
                onClick={() => void save(activity.config.items.filter((o) => o.id !== item.id))}
              >
                删
              </button>
            </span>
          </li>
        ))}
      </ul>
      <form
        className="act-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {field("title", "环节名称")}
        {field("starts_at", "开始", "datetime-local")}
        {field("ends_at", "结束（可不填）", "datetime-local")}
        {field("track", "会场（多会场时填）", "text", 30)}
        {field("location", "地点")}
        {field("speaker", "主讲人")}
        <div>
          <button
            type="submit"
            className="ev-primary"
            disabled={busy || !draft.title.trim() || !draft.starts_at}
          >
            {editing ? "保存环节" : "添加环节"}
          </button>
          {editing && (
            <button type="button" className="ev-ghost" onClick={reset}>
              取消
            </button>
          )}
        </div>
      </form>
    </>
  );
}

function CheckinBoard({
  eventId,
  activity,
  schedules,
  run,
  busy,
}: {
  eventId: string;
  activity: Checkin;
  schedules: Schedule[];
  run: Run;
  busy: boolean;
}) {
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

  return (
    <>
      <p>
        已签到 <b>{present.size}</b> / {activity.data.expected ?? 0} 人
      </p>
      {schedules.some((s) => s.config.items.length > 0) && (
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
      )}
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
          {members.map((member) => {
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
          })}
          {members.length === 0 && <li>还没有已入场的成员。</li>}
        </ul>
      )}
    </>
  );
}

/** 截止时间：改完离开输入框就保存 */
function Deadline({
  value,
  busy,
  onSave,
}: {
  value: string | null;
  busy: boolean;
  onSave: (value: string | null) => void;
}) {
  return (
    <label className="act-link">
      <span>截止时间（可不填）</span>
      <input
        key={value ?? ""}
        type="datetime-local"
        disabled={busy}
        defaultValue={localValue(value)}
        onBlur={(event) => {
          if (event.target.value !== localValue(value)) onSave(isoValue(event.target.value));
        }}
      />
    </label>
  );
}

function TeamSettings({
  eventId,
  activity,
  run,
  busy,
}: {
  eventId: string;
  activity: Team;
  run: Run;
  busy: boolean;
}) {
  const save = (config: Team["config"]) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        config,
      }),
    );
  return (
    <>
      <div className="act-form">
        <label className="act-link">
          <span>每队最多几人</span>
          <input
            key={activity.config.max_size}
            type="number"
            min={2}
            max={50}
            disabled={busy}
            defaultValue={activity.config.max_size}
            onBlur={(event) => {
              const max_size = Number(event.target.value);
              if (max_size !== activity.config.max_size) {
                void save({ ...activity.config, max_size });
              }
            }}
          />
        </label>
        <Deadline
          value={activity.config.closes_at}
          busy={busy}
          onSave={(closes_at) => void save({ ...activity.config, closes_at })}
        />
      </div>
      <ul className="act-rows">
        {activity.data.teams.map((team) => (
          <li key={team.id}>
            <span>
              {team.name}
              <small>（{team.members.map((m) => m.display_name).join("、")}）</small>
            </span>
            <button
              type="button"
              className="ap-link"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`解散“${team.name}”？`)) {
                  void run(() =>
                    activityAction(eventId, activity.id, "disband", { team_id: team.id }),
                  );
                }
              }}
            >
              解散
            </button>
          </li>
        ))}
        {activity.data.teams.length === 0 && <li>还没有队伍。</li>}
      </ul>
    </>
  );
}

function BoardSettings({
  eventId,
  activity,
  teams,
  run,
  busy,
}: {
  eventId: string;
  activity: Board;
  teams: Team[];
  run: Run;
  busy: boolean;
}) {
  const save = (change: Record<string, unknown>) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        ...change,
      }),
    );
  return (
    <>
      <div className="act-form">
        <label className="act-link">
          <span>提交单位</span>
          <select
            value={activity.links.teams ?? ""}
            disabled={busy || activity.data.entries.length > 0}
            onChange={(event) =>
              void save({ links: event.target.value ? { teams: event.target.value } : {} })
            }
          >
            <option value="">个人</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                队伍（{team.title}）
              </option>
            ))}
          </select>
        </label>
        <Deadline
          value={activity.config.closes_at}
          busy={busy}
          onSave={(closes_at) => void save({ config: { closes_at } })}
        />
      </div>
      <ul className="act-rows">
        {activity.data.entries.map((entry) => (
          <li key={entry.id}>
            <span>
              {entry.title}
              <small>（{entry.by}）</small>
            </span>
            <button
              type="button"
              className="ap-link"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`删掉“${entry.title}”？`)) {
                  void run(() =>
                    activityAction(eventId, activity.id, "remove", { entry_id: entry.id }),
                  );
                }
              }}
            >
              删除
            </button>
          </li>
        ))}
        {activity.data.entries.length === 0 && <li>还没有项目。</li>}
      </ul>
    </>
  );
}
