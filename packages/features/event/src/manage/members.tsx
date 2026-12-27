import { useState } from "react";
import { EVENT_DUTIES } from "@jiaoji/schema";
import type { EventDuty, EventMember, OwnedEvent } from "@jiaoji/schema";
import { ReviewAnswers } from "../enrollment/review";
import {
  useMemberList,
  approveAll,
  memberActions,
  visibleMembers,
  type MemberList,
} from "../enrollment/members";
import "../enrollment/enrollment.css";
import { useReportDownload } from "../report-panel";

import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";

export { RegistrationFormManager } from "../enrollment/manager";

const DUTY_LABELS: Record<EventDuty, string> = {
  admin: "管理员",
  staff: "工作人员",
  judge: "评委",
  guest: "嘉宾",
};

type MembersProps = { event: OwnedEvent; onChange: () => void };
type FilterProps = { list: MemberList; counts: ReturnType<typeof visibleMembers>["counts"] };
function MemberFilter({ list, counts }: FilterProps) {
  const { filter, setFilter } = list;
  return (
    <div className="ap-tabs" role="tablist" aria-label="成员筛选">
      {(
        [
          ["all", "全部"],
          ["pending", "待审批"],
          ["removed", "已移出"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={filter === value}
          onClick={() => setFilter(value)}
        >
          {label}
          <em>{counts[value]}</em>
        </button>
      ))}
    </div>
  );
}

function MemberToolbar({ list, counts, onChange }: FilterProps & Pick<MembersProps, "onChange">) {
  const { items, filter, event } = list;
  const files = useReportDownload(event.id, list.deny);
  const filename = (event.info.title || "活动") + "-报名名单.csv";
  return (
    <>
      <div className="ap-people-head">
        <h2>成员</h2>
        <button
          type="button"
          className="ap-link ap-export"
          onClick={() => void files.download("报名名单", filename)}
          disabled={!items?.length || files.busy || files.expired}
        >
          导出名单
        </button>
        <MemberFilter list={list} counts={counts} />
      </div>
      {files.error && (
        <p className="ev-error" role="alert">
          {files.error}
        </p>
      )}
      {!list.ended && counts.pending > 1 && filter === "pending" && (
        <div className="ap-bulk">
          <span>{counts.pending} 人在等你审批</span>
          <button
            type="button"
            className="ap-pill ap-pill-primary"
            disabled={list.busy}
            onClick={() => void approveAll(list, onChange)}
          >
            全部通过
          </button>
        </div>
      )}
    </>
  );
}

function MemberNotice({ list, empty }: { list: MemberList; empty: boolean }) {
  const { items, error, filter } = list;
  return (
    <>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {items && !error && list.notice && <p role="status">{list.notice}</p>}
      {items && empty && (
        <p className="ap-empty">
          {filter === "pending"
            ? "没有等你审批的人。"
            : filter === "removed"
              ? "没有被移出的人。"
              : "还没有人报名。把邀请码或海报发出去吧。"}
        </p>
      )}
      {!items && error && (
        <button
          type="button"
          className="en-link"
          disabled={list.busy}
          onClick={() => {
            list.setError("");
            void list.load();
          }}
        >
          重新读取成员
        </button>
      )}
      {!items && !error && <p className="ap-loading">正在加载成员…</p>}
    </>
  );
}

type MemberRowProps = {
  member: EventMember;
  list: MemberList;
  actions: ReturnType<typeof memberActions>;
};

function MemberIdentity({ member }: Pick<MemberRowProps, "member">) {
  return (
    <>
      <b className="ap-avatar" style={avatarStyle(member.display_name)} aria-hidden="true">
        {avatarText(member.display_name)}
      </b>
      <span className="ap-member-name">
        {member.display_name}
        {!member.has_profile && <ProfileStatusMark />}
        <small>
          {member.state === "pending"
            ? "等你通过"
            : member.state === "removed"
              ? "已移出"
              : member.joined_at
                ? `${describeTime(member.joined_at, null).date}加入`
                : "已加入"}
        </small>
      </span>
    </>
  );
}

function Duties({ member, list, actions }: MemberRowProps) {
  const { event } = list;
  const { setDuties } = actions;
  return (
    <details className="ap-duties">
      <summary>
        {member.duties.length
          ? member.duties.map((duty) => DUTY_LABELS[duty]).join("、")
          : "设身份"}
      </summary>
      <span>
        {EVENT_DUTIES.map((duty) => {
          const on = member.duties.includes(duty);
          return (
            <button
              key={duty}
              type="button"
              className={on ? "ap-pill ap-pill-primary" : "ap-pill"}
              aria-pressed={on}
              disabled={list.busy || (duty === "admin" && !event.is_owner)}
              onClick={() =>
                void setDuties(
                  member.user_id,
                  on ? member.duties.filter((item) => item !== duty) : [...member.duties, duty],
                )
              }
            >
              {DUTY_LABELS[duty]}
            </button>
          );
        })}
      </span>
    </details>
  );
}

function PendingActions({ member, actions, list }: MemberRowProps) {
  const { act } = actions;
  return (
    <>
      <button
        type="button"
        className="ap-pill ap-pill-primary"
        disabled={list.busy || list.ended}
        onClick={() => act(member.user_id, "approve")}
      >
        通过
      </button>
      <button
        type="button"
        className="ap-pill"
        disabled={list.busy}
        onClick={() => act(member.user_id, "reject")}
      >
        拒绝
      </button>
    </>
  );
}

function RemoveMember({ list, member, actions }: MemberRowProps) {
  const { removing, setRemoving } = list;
  const { act } = actions;
  return removing === member.user_id ? (
    <>
      <button
        type="button"
        className="ap-pill ap-pill-danger"
        disabled={list.busy}
        onClick={() => act(member.user_id, "remove")}
      >
        确认移出
      </button>
      <button type="button" className="ap-pill" onClick={() => setRemoving("")}>
        取消
      </button>
    </>
  ) : (
    <button
      type="button"
      className="ap-pill ap-pill-quiet"
      disabled={list.busy}
      onClick={() => setRemoving(member.user_id)}
    >
      移出
    </button>
  );
}

function ReapplyConfirmation({
  member,
  list,
  actions,
  close,
}: MemberRowProps & { close: () => void }) {
  function allow() {
    close();
    void actions.act(member.user_id, "allow_reapply");
  }
  return (
    <>
      <p className="en-muted">
        允许“{member.display_name}”重新报名？对方仍需打开本场邀请，按当前规则报名或核验名单。
        这一步不会直接入场或恢复职责。
      </p>
      <button
        type="button"
        className="ap-pill ap-pill-primary"
        disabled={list.busy || list.ended}
        onClick={allow}
      >
        确认允许重新报名
      </button>
      <button type="button" className="ap-pill" onClick={close}>
        取消
      </button>
    </>
  );
}

function RemovedActions(props: MemberRowProps) {
  const [confirming, setConfirming] = useState(false);
  const { list, member, actions } = props;
  const disabled = list.busy || list.ended;
  if (confirming) return <ReapplyConfirmation {...props} close={() => setConfirming(false)} />;
  return (
    <>
      <button
        type="button"
        className="ap-pill"
        disabled={disabled}
        onClick={() => actions.act(member.user_id, "approve")}
      >
        放回来
      </button>
      <button
        type="button"
        className="ap-pill"
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        允许重新报名
      </button>
    </>
  );
}

function MemberRow(props: MemberRowProps) {
  const { member, list } = props;
  const protectedAdmin = member.duties.includes("admin") && !list.event.is_owner;
  return (
    <li data-state={member.state}>
      <MemberIdentity member={member} />
      {protectedAdmin && <span className="en-muted">管理员 · 仅创建者可调整</span>}
      {!protectedAdmin && member.state === "active" && <Duties {...props} />}
      <div className="ap-member-actions">
        <ReviewAnswers eventId={list.event.id} member={member} />
        {member.state === "pending" && <PendingActions {...props} />}
        {!protectedAdmin && member.state === "active" && <RemoveMember {...props} />}
        {!protectedAdmin && member.state === "removed" && <RemovedActions {...props} />}
      </div>
    </li>
  );
}

export function Members(props: MembersProps) {
  return <CurrentMembers key={props.event.id} {...props} />;
}

function CurrentMembers({ event, onChange }: MembersProps) {
  const list = useMemberList(event);
  const actions = memberActions(list, onChange);
  const { counts, shown } = visibleMembers(list);
  return (
    <section id="event-members" className="ap-card ap-people en-members">
      <MemberToolbar list={list} counts={counts} onChange={onChange} />
      {list.ended && <p className="en-muted">活动已结束，不能再批准或恢复入场。</p>}
      {list.filter === "removed" ? (
        <p className="en-muted">
          “放回来”会在有名额、已补齐必答题时直接入场。“允许重新报名”只解除移出限制，不占名额。无论选哪一种，原有职责不会恢复。
        </p>
      ) : (
        <p className="en-muted">
          工作人员不能读答卷。评委也可正常参会，须在具体比赛中获指定才能评分。只有创建者能任免管理员。
        </p>
      )}
      <MemberNotice list={list} empty={shown.length === 0} />
      <ul className="ap-members">
        {shown.map((member) => (
          <MemberRow key={member.user_id} member={member} list={list} actions={actions} />
        ))}
      </ul>
    </section>
  );
}
