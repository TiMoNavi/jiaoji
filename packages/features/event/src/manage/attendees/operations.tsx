import { useState } from "react";
import { EVENT_DUTIES, type EventDuty, type EventMember } from "@jiaoji/schema";
import type { MemberList, memberActions } from "../../enrollment/members";
import { attendanceKey, type Attendance } from "./attendance";

const dutyLabels: Record<EventDuty, string> = {
  admin: "管理员",
  staff: "工作人员",
  judge: "评委",
  guest: "嘉宾",
};

export type Controls = {
  list: MemberList;
  actions: ReturnType<typeof memberActions>;
  attendance: Attendance;
};
type Row = Controls & {
  member: EventMember;
  removal: { target: string; ask: (target: string) => void };
};

export function protectedAdmin(member: EventMember, list: MemberList) {
  return member.duties.includes("admin") && !list.event.is_owner;
}

function Duties({ member, list, actions }: Row) {
  const { duties, user_id } = member;
  if (protectedAdmin(member, list)) return <small>管理员 · 只有创建者能调整</small>;
  return (
    <div className="attendee-duties">
      {EVENT_DUTIES.map((duty) => {
        const on = duties.includes(duty);
        const next = on ? duties.filter((item) => item !== duty) : [...duties, duty];
        return (
          <button
            key={duty}
            type="button"
            aria-pressed={on}
            disabled={list.busy || !!list.readError || (duty === "admin" && !list.event.is_owner)}
            onClick={() => void actions.setDuties(user_id, next)}
          >
            {dutyLabels[duty]}
          </button>
        );
      })}
    </div>
  );
}

function Review({ member, list, actions }: Row) {
  return (
    <div className="attendee-review">
      <button
        type="button"
        disabled={list.busy}
        onClick={() => void actions.act(member.user_id, "reject")}
      >
        不通过
      </button>
      {!list.ended && (
        <button
          type="button"
          className="host-primary"
          disabled={list.busy}
          onClick={() => void actions.act(member.user_id, "approve")}
        >
          通过
        </button>
      )}
    </div>
  );
}

function Remove({ list, member, actions, attendance, removal }: Row) {
  const { busy } = list;
  const target = attendanceKey(attendance, member.user_id);
  if (protectedAdmin(member, list)) return <small>管理员 · 仅创建者可移出</small>;
  if (removal.target === target)
    return (
      <>
        <button
          type="button"
          className="attendee-danger"
          disabled={busy}
          onClick={() => {
            removal.ask("");
            void actions.act(member.user_id, "remove");
          }}
        >
          确认移出
        </button>
        <button type="button" onClick={() => removal.ask("")}>
          取消
        </button>
      </>
    );
  return (
    <button type="button" disabled={busy} onClick={() => removal.ask(target)}>
      移出
    </button>
  );
}

function Restore({ member, list, actions }: Row) {
  const [confirming, setConfirming] = useState(false);
  if (list.ended) return null;
  if (confirming)
    return (
      <>
        <small>
          允许“{member.display_name}”按当前规则重新报名或核验名单？这不会直接入场或恢复职责。
        </small>
        <button
          type="button"
          disabled={list.busy}
          onClick={() => {
            setConfirming(false);
            void actions.act(member.user_id, "allow_reapply");
          }}
        >
          确认允许重新报名
        </button>
        <button type="button" onClick={() => setConfirming(false)}>
          取消
        </button>
      </>
    );
  return (
    <>
      <button
        type="button"
        disabled={list.busy}
        onClick={() => void actions.act(member.user_id, "approve")}
      >
        放回来
      </button>
      <button type="button" disabled={list.busy} onClick={() => setConfirming(true)}>
        允许重新报名
      </button>
    </>
  );
}

function AttendanceActions({ member, list, attendance }: Row) {
  const [confirm, setConfirm] = useState(false);
  const { desk, references, mark } = attendance;
  const id = member.user_id;
  const done = desk?.done.has(id);
  if (!desk || !references?.get(id)?.checkin_ref) return done ? <small>已签到</small> : null;
  if (done && confirm)
    return (
      <>
        <button
          type="button"
          className="attendee-danger"
          disabled={list.busy}
          onClick={() => {
            setConfirm(false);
            void mark([id], false);
          }}
        >
          确认撤销签到
        </button>
        <button type="button" onClick={() => setConfirm(false)}>
          取消
        </button>
      </>
    );
  return (
    <button
      type="button"
      className="attendee-link"
      disabled={list.busy}
      onClick={() => (done ? setConfirm(true) : void mark([id], true))}
    >
      {done ? "已签到 · 撤销" : "补签"}
    </button>
  );
}

export function Operations(props: Row) {
  const { list, member, actions } = props;
  if (list.locked) return null;
  if (member.pending_decision) return <small>等待处理</small>;
  if (list.mode === "admins") return <Duties {...props} />;
  if (member.state === "pending") return <Review {...props} />;
  if (member.state === "removed") return <Restore {...props} />;
  const waiting = member.state === "waitlisted";
  return (
    <>
      {waiting && !list.ended && (
        <button
          type="button"
          className="attendee-link"
          disabled={list.busy}
          onClick={() => void actions.act(member.user_id, "promote")}
        >
          让 TA 来
        </button>
      )}
      {!waiting && (
        <AttendanceActions key={attendanceKey(props.attendance, member.user_id)} {...props} />
      )}
      <Remove {...props} />
    </>
  );
}
