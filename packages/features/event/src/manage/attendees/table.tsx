import { useState } from "react";
import type { EventMember } from "@jiaoji/schema";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";
import { MemberPortrait } from "../../member-portrait";
import { ReviewAnswers } from "../../enrollment/review";
import { Operations, protectedAdmin, type Controls } from "./operations";
import { attendanceKey } from "./attendance";
import type { Excerpt } from "./answers";
import { memberBatchLimit, type BatchAction } from "../../enrollment/members";

type Props = Controls & { shown: EventMember[]; answers?: Map<string, Excerpt> };

export function selectable(member: EventMember, list: Controls["list"]) {
  return (
    !list.locked &&
    !member.pending_decision &&
    !protectedAdmin(member, list) &&
    list.mode !== "admins" &&
    member.state !== "removed"
  );
}

export function selectedRows(
  available: string[],
  attendance: Pick<Controls["attendance"], "desk" | "references">,
  picked: ReadonlySet<string>,
) {
  const selected = available.filter((id) => picked.has(attendanceKey(attendance, id)));
  const first = available.slice(0, memberBatchLimit);
  const full = !!first.length && first.every((id, index) => selected[index] === id);
  return { available, first, selected, full, checked: new Set(selected) };
}

function useSelection({ list, shown, attendance }: Props) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [target, ask] = useState("");
  const available = shown.filter((row) => selectable(row, list)).map((row) => row.user_id);
  const rows = selectedRows(available, attendance, picked);
  function pick(ids: string[]) {
    const batch = ids.slice(0, memberBatchLimit);
    setPicked(new Set(batch.map((id) => attendanceKey(attendance, id))));
    ask("");
  }
  function toggle(id: string) {
    const { checked, selected } = rows;
    pick(checked.has(id) ? selected.filter((key) => key !== id) : [...selected, id]);
  }
  return { ...rows, pick, toggle, removal: { target, ask } };
}

type Selection = ReturnType<typeof useSelection>;
type Group = Controls & { selection: Selection };

function BulkDecision({
  list,
  apply,
}: {
  list: Controls["list"];
  apply: (value: BatchAction) => void;
}) {
  if (list.filter === "waitlisted" && !list.ended)
    return (
      <button type="button" onClick={() => apply("promote")}>
        让他们来
      </button>
    );
  if (list.filter !== "pending") return null;
  return (
    <>
      <button type="button" onClick={() => apply("reject")}>
        不通过
      </button>
      {!list.ended && (
        <button type="button" onClick={() => apply("approve")}>
          通过
        </button>
      )}
    </>
  );
}

function BulkRemove({ apply }: { apply: (value: BatchAction) => void }) {
  const [confirm, ask] = useState(false);
  if (confirm)
    return (
      <button type="button" className="attendee-danger" onClick={() => apply("remove")}>
        确认移出
      </button>
    );
  return (
    <button type="button" onClick={() => ask(true)}>
      移出
    </button>
  );
}

function Bulk({ list, actions, attendance, selection }: Group) {
  const { selected, pick } = selection;
  if (!selected.length) return null;
  const toMark = selected.filter(
    (id) => attendance.references?.get(id)?.checkin_ref && !attendance.desk?.done.has(id),
  );
  function apply(action: BatchAction) {
    void actions.batch(selected, action);
    pick([]);
  }
  function supplement() {
    void attendance.mark(toMark, true);
    pick([]);
  }
  return (
    <fieldset className="attendee-bulk" disabled={list.busy}>
      <span>已选 {selected.length} 人</span>
      <BulkDecision list={list} apply={apply} />
      {!!toMark.length && (
        <button type="button" onClick={supplement}>
          补签 {toMark.length} 人
        </button>
      )}
      {list.filter !== "pending" && <BulkRemove key={selected.join()} apply={apply} />}
      <button type="button" onClick={() => pick([])}>
        取消选择
      </button>
    </fieldset>
  );
}

function Identity({ member, reference }: { member: EventMember; reference?: string }) {
  const time = member.waitlisted_at ?? member.joined_at;
  const label = time ? describeTime(time, null) : undefined;
  const detail =
    member.state === "pending"
      ? "申请参加"
      : member.state === "removed"
        ? "已移出"
        : member.state === "waitlisted"
          ? "排候补"
          : "报名";
  return (
    <span className="attendee-identity">
      <MemberPortrait size={44} />
      <span>
        <b>{member.display_name}</b>
        {!member.has_profile && <ProfileStatusMark />}
        <small>
          {label && detail !== "已移出" ? label.date + " " : ""}
          {detail}
        </small>
        {reference && <small>核对号 {reference}</small>}
      </span>
    </span>
  );
}

function TableHeader({ list, selection }: Pick<Group, "list" | "selection">) {
  const { first, available, full, pick } = selection;
  const label =
    available.length > first.length
      ? "选择本栏前 " + memberBatchLimit + " 位可操作的人"
      : "全选本栏可操作的人";
  return (
    <thead>
      <tr>
        <th className="attendee-select" scope="col">
          {!!available.length && (
            <input
              type="checkbox"
              checked={full}
              disabled={list.busy}
              aria-label={label}
              onChange={() => pick(full ? [] : first)}
            />
          )}
        </th>
        <th scope="col">姓名</th>
        {list.mode !== "admins" && (
          <th scope="col">{list.filter === "pending" ? "报名回答" : "报名资料"}</th>
        )}
        {!list.locked && <th scope="col">{list.mode === "admins" ? "职责" : "操作"}</th>}
      </tr>
    </thead>
  );
}

type RowProps = Group & { member: EventMember; excerpt?: Excerpt };

function SelectMember({
  member,
  selection,
  list,
}: Pick<RowProps, "member" | "selection" | "list">) {
  if (!selectable(member, list)) return null;
  const checked = selection.checked.has(member.user_id);
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={list.busy || (!checked && selection.selected.length === memberBatchLimit)}
      aria-label={"选择" + member.display_name}
      onChange={() => selection.toggle(member.user_id)}
    />
  );
}

function Row({ member, excerpt, selection, ...control }: RowProps) {
  const { list, attendance } = control;
  const id = member.user_id;
  return (
    <tr data-state={member.state}>
      <td className="attendee-select">
        <SelectMember member={member} selection={selection} list={list} />
      </td>
      <th scope="row">
        <Identity member={member} reference={attendance.references?.get(id)?.checkin_ref} />
      </th>
      {list.mode !== "admins" && (
        <td className="attendee-excerpt">
          {excerpt && (
            <p>
              <small>{excerpt.question}</small>
              {excerpt.answer}
            </p>
          )}
          <ReviewAnswers eventId={list.event.id} member={member} />
        </td>
      )}
      {!list.locked && (
        <td>
          <div className="attendee-actions">
            <Operations member={member} removal={selection.removal} {...control} />
          </div>
        </td>
      )}
    </tr>
  );
}

export function AttendeeTable(props: Props) {
  const { shown, list, answers, ...rest } = props;
  const selection = useSelection(props);
  if (!shown.length) return null;
  return (
    <>
      {selection.available.length > memberBatchLimit && (
        <p className="attendee-select-note">
          一次最多处理 {memberBatchLimit} 人，勾选表头只选前 {memberBatchLimit} 位可操作的人。
        </p>
      )}
      <Bulk selection={selection} list={list} {...rest} />
      <div className="attendee-table-frame">
        <table
          className="attendee-table"
          aria-label={list.mode === "admins" ? "一起管理的人" : "报名的人"}
        >
          <TableHeader list={list} selection={selection} />
          <tbody>
            {shown.map((member) => (
              <Row
                key={member.user_id}
                member={member}
                selection={selection}
                list={list}
                excerpt={answers?.get(member.user_id)}
                {...rest}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
