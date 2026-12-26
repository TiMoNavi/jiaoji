import { EVENT_DUTIES } from "@jiaoji/schema";
import type { EventDuty, EventMember, MemberAction, OwnedEvent } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";

type Filter = "all" | "pending" | "removed";

const DUTY_LABELS: Record<EventDuty, string> = {
  admin: "管理员",
  staff: "工作人员",
  judge: "评委",
  guest: "嘉宾",
};

type MembersProps = { event: OwnedEvent; onChange: () => void };
function useMemberList(event: OwnedEvent) {
  const [items, setItems] = useState<EventMember[] | null>(null);
  const [removing, setRemoving] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>(event.pending_count > 0 ? "pending" : "all");

  const load = useCallback(
    () =>
      api<{ items: EventMember[] }>(`/events/${event.id}/members`).then(
        (data) => setItems(data.items.filter((item) => item.role === "member")),
        (failure) => setError(errorText(failure)),
      ),
    [event.id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return { event, items, removing, error, filter, setFilter, setRemoving, setError, load };
}

type MemberList = ReturnType<typeof useMemberList>;
function memberActions({ event, setError, setRemoving, load }: MemberList, onChange: () => void) {
  async function setDuties(userId: string, duties: EventDuty[]) {
    setError("");
    try {
      await api(`/events/${event.id}/members/${userId}/duties`, "PUT", { duties });
      await load();
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  async function act(userId: string, action: MemberAction) {
    setError("");
    try {
      await api(`/events/${event.id}/members/${userId}`, "PATCH", { action });
      setRemoving("");
      await load();
      onChange();
    } catch (failure) {
      setError(errorText(failure));
    }
  }
  return { act, setDuties };
}

/** 一次通过所有待审批的人；超过名额的会被服务端拒绝，到那里就停 */
async function approveAll({ items, event, setError, load }: MemberList, onChange: () => void) {
  setError("");
  try {
    for (const member of (items ?? []).filter((m) => m.state === "pending")) {
      await api(`/events/${event.id}/members/${member.user_id}`, "PATCH", { action: "approve" });
    }
  } catch (failure) {
    setError(errorText(failure));
  }
  await load();
  onChange();
}

/** 导出报名名单：只有昵称、状态和入场时间，没有联系方式 */
function exportCsv({ event, items }: MemberList) {
  const rows = [
    ["昵称", "状态", "入场时间"],
    ...(items ?? []).map((m) => [
      m.display_name,
      { active: "已报名", pending: "待审批", removed: "已移出", left: "已退出" }[m.state],
      m.joined_at ?? "",
    ]),
  ];
  const text = rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${event.info.title || "活动"}-报名名单.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function visibleMembers({ items, filter }: MemberList) {
  const order = { pending: 0, active: 1, removed: 2, left: 3 };
  const all = [...(items ?? [])].sort((a, b) => order[a.state] - order[b.state]);
  const counts = {
    all: all.filter((m) => m.state === "active" || m.state === "pending").length,
    pending: all.filter((m) => m.state === "pending").length,
    removed: all.filter((m) => m.state === "removed").length,
  };
  const shown = all.filter((member) =>
    filter === "all"
      ? member.state === "active" || member.state === "pending"
      : member.state === filter,
  );
  return { counts, shown };
}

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
  const { items, filter } = list;
  return (
    <>
      <div className="ap-people-head">
        <h2>成员</h2>
        <button
          type="button"
          className="ap-link ap-export"
          onClick={() => exportCsv(list)}
          disabled={!items?.length}
        >
          导出名单
        </button>
        <MemberFilter list={list} counts={counts} />
      </div>
      {counts.pending > 1 && filter === "pending" && (
        <div className="ap-bulk">
          <span>{counts.pending} 人在等你审批</span>
          <button
            type="button"
            className="ap-pill ap-pill-primary"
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
      {items && empty && (
        <p className="ap-empty">
          {filter === "pending"
            ? "没有等你审批的人。"
            : filter === "removed"
              ? "没有被移出的人。"
              : "还没有人报名。把邀请码或海报发出去吧。"}
        </p>
      )}
      {!items && <p className="ap-loading">正在加载成员…</p>}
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
              disabled={duty === "admin" && !event.is_owner}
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

function PendingActions({ member, actions }: MemberRowProps) {
  const { act } = actions;
  return (
    <>
      <button
        type="button"
        className="ap-pill ap-pill-primary"
        onClick={() => act(member.user_id, "approve")}
      >
        通过
      </button>
      <button type="button" className="ap-pill" onClick={() => act(member.user_id, "reject")}>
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
      onClick={() => setRemoving(member.user_id)}
    >
      移出
    </button>
  );
}

function MemberRow(props: MemberRowProps) {
  const {
    member,
    actions: { act },
  } = props;
  return (
    <li data-state={member.state}>
      <MemberIdentity member={member} />
      {member.state === "active" && <Duties {...props} />}
      <span className="ap-member-actions">
        {member.state === "pending" && <PendingActions {...props} />}
        {member.state === "active" && <RemoveMember {...props} />}
        {member.state === "removed" && (
          <button type="button" className="ap-pill" onClick={() => act(member.user_id, "approve")}>
            放回来
          </button>
        )}
      </span>
    </li>
  );
}

export function Members({ event, onChange }: MembersProps) {
  const list = useMemberList(event);
  const actions = memberActions(list, onChange);
  const { counts, shown } = visibleMembers(list);
  return (
    <section id="event-members" className="ap-card ap-people">
      <MemberToolbar list={list} counts={counts} onChange={onChange} />
      <MemberNotice list={list} empty={shown.length === 0} />
      <ul className="ap-members">
        {shown.map((member) => (
          <MemberRow key={member.user_id} member={member} list={list} actions={actions} />
        ))}
      </ul>
    </section>
  );
}
