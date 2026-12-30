import type { ActivityView, EventMember, OnsitePeople } from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import { useEffect, useMemo, useState } from "react";
import type { Run } from "../activity-types";
import type { DeskState } from "../module-view";
import type { EventClock } from "./clock";
import { useCommand } from "./commands";
import { useMemberRevision } from "./live";
import { MemberList, ListError } from "./members";
import { deskAccess, deskFor, statusOf } from "./model";
import { onsitePeople, request } from "./network";
import { deskPeople, validId } from "./routes";

type DeskProps = {
  eventId: string;
  activity: ActivityView;
  manager: boolean;
  clock: EventClock;
  run: Run;
  busy: boolean;
};

type Roster = Awaited<ReturnType<typeof onsitePeople>>;
type Person = OnsitePeople["items"][number];

export async function rosterFor(
  eventId: string,
  id: string,
  correctionsOnly: boolean,
  includeSelf: boolean,
): Promise<Roster> {
  if (!correctionsOnly) return onsitePeople(eventId, id);
  // 改期到将来后，现场查询暂停。只有管理者能核对和撤销改期前的记录。
  const list = await request<{ items: EventMember[] }>(`/events/${eventId}/members`);
  // 管理名单不带本人编号，不能按显示名猜测管理员是否也是参加者。
  const self = includeSelf ? undefined : (await request<{ id: string }>("/account/me")).id;
  if (!includeSelf && (!self || !validId(self)))
    throw new Error("无法核对本人身份，请刷新名单后重试。");
  return {
    self_id: self?.toLowerCase(),
    items: list.items
      .filter((p) => p.role === "member" && p.state === "active")
      .map(({ user_id, display_name }) => ({ user_id, display_name })),
  };
}

function useRoster(eventId: string, activity: ActivityView, correctionsOnly: boolean) {
  const { id } = activity;
  const includeSelf = deskFor(activity.kind)?.includeSelf ?? false;
  const revision = useMemberRevision();
  const [list, setList] = useState<Roster>();
  const [message, setMessage] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await rosterFor(eventId, id, correctionsOnly, includeSelf);
        if (stopped) return;
        setList(response);
        setMessage("");
        if (revision === undefined) timer = setTimeout(() => void load(), 20_000);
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
  }, [eventId, id, correctionsOnly, includeSelf, round, revision]);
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

function TaskSelector({
  options,
  value,
  set,
}: {
  options: NonNullable<DeskState["options"]>;
  value: string;
  set: (value: string) => void;
}) {
  return (
    <label>
      要确认的任务
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">请选择一项任务</option>
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
    </label>
  );
}

export function StaffDesk(props: DeskProps) {
  const { activity, manager, clock } = props;
  const [id, setId] = useState("");
  const adapter = useMemo(() => deskFor(activity.kind), [activity.kind]);
  const status = statusOf(activity, clock);
  const access = deskAccess(activity, clock, manager);
  const locked = access === "corrections";
  const desk = useMemo(() => adapter?.read(activity), [activity, adapter]);
  if (!adapter || !desk || access === "blocked")
    return <p className="ec-note">{status}，当前不能现场确认。</p>;
  const selected = desk.options?.some((item) => item.id === id);
  return (
    <div className="ec-stack">
      {manager && status !== "已开放" && (
        <p className="ec-note">{locked ? "仅可撤销原记录。" : "仅管理者可以补录或纠错。"}</p>
      )}
      {desk.options && (
        <TaskSelector options={desk.options} value={selected ? id : ""} set={setId} />
      )}
      {selected && status === "已开放" && desk.codes?.[id] && (
        <RevealCode key={id} value={desk.codes[id]!} />
      )}
      {(!desk.options || selected) && (
        <DeskList
          key={activity.id + String(locked)}
          {...props}
          locked={locked}
          desk={desk}
          action={adapter.action}
          task={id}
        />
      )}
    </div>
  );
}

type ListProps = DeskProps & { locked: boolean; task: string; desk: DeskState; action: string };

function ReferenceNote({ desk, refs }: { desk: DeskState; refs: boolean }) {
  if (!desk.sessionLabel && !refs) return null;
  return (
    <div className="ec-note">
      {desk.sessionLabel && <strong>{desk.sessionLabel}</strong>}
      {refs && <p>请与本人签到页上的核对号比对。核对号只用来区分同名成员，不能验证身份。</p>}
    </div>
  );
}

function ambiguousNames(list?: Roster) {
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { display_name } of list?.items ?? []) {
    if (names.has(display_name)) duplicates.add(display_name);
    names.add(display_name);
  }
  return duplicates;
}

function correctionRoster(list: Roster | undefined, desk: DeskState, locked: boolean) {
  const { references } = desk;
  if (!locked || !list || !references) return list;
  // 改期后现场名单已停用。只对原签到记录补齐核对号，不扩大可见名单。
  return {
    ...list,
    items: list.items.map((person) => ({ ...person, checkin_ref: references.get(person.user_id) })),
  };
}

function PendingFilter({
  label,
  checked,
  set,
}: {
  label: string;
  checked: boolean;
  set: (active: boolean) => void;
}) {
  return (
    <label className="ec-check">
      <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />仅{label}
    </label>
  );
}

function DeskList(props: ListProps) {
  const { eventId, activity, task, locked, clock, busy, desk } = props;
  const { list: roster, message, retry } = useRoster(eventId, activity, locked);
  const list = correctionRoster(roster, desk, locked);
  const [pendingOnly, setPendingOnly] = useState(false);
  const row = { busy, mark: useMarker(props), desk };
  const records = useMemo(
    () => desk.records(task, clock.zone, locked),
    [desk, task, clock.zone, locked],
  );
  if (message) return <ListError message={message} retry={retry} />;
  const filter = locked ? "confirmed" : pendingOnly ? "pending" : "all";
  const people = deskPeople(list, activity.kind, records, filter);
  const refs = !!desk.references && !!list?.items.some((p) => p.checkin_ref);
  const ambiguous = ambiguousNames(list);
  const missing = (person: Person) =>
    !!desk.references && !person.checkin_ref && ambiguous.has(person.display_name);
  return (
    <>
      <ReferenceNote desk={desk} refs={refs} />
      {!locked && (
        <PendingFilter label={desk.pendingLabel} checked={pendingOnly} set={setPendingOnly} />
      )}
      <MemberList
        people={people}
        checkin={refs}
        retry={retry}
        loading={!list}
        render={(person) => (
          <PersonRow
            {...row}
            person={person}
            record={records.get(person.user_id)}
            missingRef={missing(person)}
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
  desk: DeskState;
  missingRef: boolean;
};

function PersonRow({ person, busy, mark, record, desk, missingRef }: RowProps) {
  const action = record ? "撤销" : desk.confirmLabel;
  const perform = () => {
    const name =
      person.display_name + (person.checkin_ref ? " · 核对号 " + person.checkin_ref : "");
    const where = desk.sessionLabel ? desk.sessionLabel + "\n" : "";
    const prompt = record ? `撤销“${name}”的${desk.recordLabel}记录？` : `为“${name}”${action}？`;
    if (window.confirm(where + prompt)) mark(person, !record);
  };
  return (
    <>
      <span>
        {person.display_name}
        {person.checkin_ref && <small>核对号 {person.checkin_ref}</small>}
        {missingRef && <small>存在同名成员，缺少核对号，请刷新名单后再试。</small>}
        <small>{record || desk.pendingLabel}</small>
      </span>
      <button
        type="button"
        className={record ? "ap-link ec-danger" : "ev-ghost"}
        disabled={busy || missingRef}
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

function useMarker({ eventId, activity, task, run, desk, action }: ListProps) {
  const act = useCommand(eventId, activity.id, run);
  return (person: Person, done: boolean) => {
    void act(action, desk.mark(person.user_id, done, task, person.checkin_ref));
  };
}
