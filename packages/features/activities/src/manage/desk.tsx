import type { EventMember, Person } from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import { useEffect, useMemo, useState } from "react";
import type { Checkin, Tasks, Run } from "../activity-types";
import { stamp, type EventClock } from "./clock";
import { useCommand } from "./commands";
import { MemberList, ListError } from "./members";
import { deskAccess, statusOf } from "./model";
import { onsitePeople, request } from "./network";
import { checkinSource, deskPeople } from "./routes";

type DeskProps = {
  eventId: string;
  activity: Checkin | Tasks;
  manager: boolean;
  clock: EventClock;
  run: Run;
  busy: boolean;
};

type Roster = Awaited<ReturnType<typeof onsitePeople>>;

async function rosterFor(eventId: string, id: string, correctionsOnly: boolean): Promise<Roster> {
  if (!correctionsOnly) return onsitePeople(eventId, id);
  // 改期到将来后，现场查询暂停。只有管理者能核对和撤销改期前的记录。
  const list = await request<{ items: EventMember[] }>(`/events/${eventId}/members`);
  return {
    items: list.items
      .filter((p) => p.role === "member" && p.state === "active")
      .map(({ user_id, display_name }) => ({ user_id, display_name })),
  };
}

function useRoster(eventId: string, id: string, correctionsOnly: boolean) {
  const [list, setList] = useState<Roster>();
  const [message, setMessage] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await rosterFor(eventId, id, correctionsOnly);
        if (stopped) return;
        setList(response);
        setMessage("");
        timer = setTimeout(() => void load(), 20_000);
      } catch (error) {
        if (stopped) return;
        setList(undefined);
        setMessage(errorText(error));
      }
    }
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [eventId, id, correctionsOnly, round]);
  return {
    list,
    message,
    retry: () => {
      setList(undefined);
      setMessage("");
      setRound(round + 1);
    },
  };
}

export function StaffDesk(props: DeskProps) {
  const { activity, manager, clock } = props;
  const [id, setId] = useState("");
  const task = activity.kind === "tasks" && activity.config.tasks.find((item) => item.id === id);
  const status = statusOf(activity, clock);
  const access = deskAccess(activity, clock, manager);
  const locked = access === "corrections";
  if (access === "blocked") {
    return <p className="ec-note">{status}，当前不能现场确认。</p>;
  }
  return (
    <div className="ec-stack">
      {manager && status !== "已开放" && (
        <p className="ec-note">{locked ? "仅可撤销原记录。" : "仅管理者可以补录或纠错。"}</p>
      )}
      {activity.kind === "tasks" && (
        <label>
          要确认的任务
          <select value={task ? id : ""} onChange={(e) => setId(e.target.value)}>
            <option value="">请选择一项任务</option>
            {activity.config.tasks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {activity.kind === "tasks" && task && status === "已开放" && activity.data.codes?.[id] && (
        <RevealCode key={id} value={activity.data.codes[id]!} />
      )}
      {(task || activity.kind === "checkin") && (
        <DeskList key={activity.id + String(locked)} {...props} locked={locked} task={id} />
      )}
    </div>
  );
}

function recordsFor(activity: Checkin | Tasks, task: string, zone: string) {
  const records = new Map<string, string>();
  if (activity.kind === "checkin") {
    for (const entry of activity.data.present ?? []) {
      records.set(
        entry.user_id,
        stamp(entry.at, zone) + " · " + checkinSource(entry.source, entry.by),
      );
    }
  } else {
    for (const row of activity.data.progress ?? [])
      if (row.done.includes(task)) records.set(row.user_id, "已完成");
  }
  return records;
}

type ListProps = DeskProps & { locked: boolean; task: string };

function DeskList(props: ListProps) {
  const { eventId, activity, task, locked, clock, busy } = props;
  const { list, message, retry } = useRoster(eventId, activity.id, locked);
  const [pendingOnly, setPendingOnly] = useState(false);
  const mark = useMarker(props);
  const records = useMemo(
    () => recordsFor(activity, task, clock.zone),
    [activity, task, clock.zone],
  );
  if (message) return <ListError message={message} retry={retry} />;
  const filter = locked ? "confirmed" : pendingOnly ? "pending" : "all";
  const people = deskPeople(list, activity.kind, records, filter);
  return (
    <>
      {!locked && (
        <PendingFilter
          attendance={activity.kind === "checkin"}
          checked={pendingOnly}
          set={setPendingOnly}
        />
      )}
      <MemberList
        people={people}
        retry={retry}
        loading={!list}
        render={(person) => (
          <PersonRow
            person={person}
            busy={busy}
            mark={mark}
            record={records.get(person.user_id)}
            attendance={activity.kind === "checkin"}
          />
        )}
      />
    </>
  );
}

type RowProps = {
  person: Person;
  busy: boolean;
  mark: (person: Person, done: boolean) => void;
  record?: string;
  attendance: boolean;
};

function PersonRow({ person, busy, mark, record, attendance }: RowProps) {
  const action = record ? "撤销" : attendance ? "补签" : "确认打卡";
  const perform = () => {
    const name = person.display_name;
    const prompt = record
      ? `撤销“${name}”的${attendance ? "签到" : "打卡"}记录？`
      : `为“${name}”${action}？`;
    if (window.confirm(prompt)) mark(person, !record);
  };
  return (
    <>
      <span>
        {person.display_name}
        <small>{record || (attendance ? "未签到" : "未完成")}</small>
      </span>
      <button
        type="button"
        className={record ? "ap-link ec-danger" : "ev-ghost"}
        disabled={busy}
        onClick={perform}
      >
        {action}
      </button>
    </>
  );
}

export function RevealCode({ value }: { value: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="act-add">
      <button
        type="button"
        className="ev-ghost"
        onClick={() => setShow(!show)}
        aria-expanded={show}
      >
        {show ? "收起口令" : "查看现场口令"}
      </button>
      {show && <strong>{value}</strong>}
    </div>
  );
}

function PendingFilter({
  attendance,
  checked,
  set,
}: {
  attendance: boolean;
  checked: boolean;
  set: (checked: boolean) => void;
}) {
  return (
    <label className="ec-check">
      <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />
      {attendance ? "仅未签到" : "仅未完成"}
    </label>
  );
}

function useMarker({ eventId, activity, task, run }: ListProps) {
  const act = useCommand(eventId, activity.id, run);
  return (person: Person, done: boolean) => {
    const user_id = person.user_id;
    const input =
      activity.kind === "checkin" ? { user_id, present: done } : { user_id, task_id: task, done };
    void act("mark", input);
  };
}
