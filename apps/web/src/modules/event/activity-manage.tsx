"use client";

/** 主办方管理页的“现场板块”：开日程和签到、排环节、看签到、人工补签。 */
import type { ActivityKind, ActivityView, EventMember, ScheduleItem } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { activityAction, clockText, newId, useActivities } from "./activity-api";
import { api, errorText } from "./api";

type Schedule = Extract<ActivityView, { kind: "schedule" }>;
type Checkin = Extract<ActivityView, { kind: "checkin" }>;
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
