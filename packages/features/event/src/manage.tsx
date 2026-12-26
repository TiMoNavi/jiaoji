"use client";

import { EVENT_DUTIES } from "@jiaoji/schema";
import type {
  EventDuty,
  EventMember,
  EventSettingsEdit,
  MemberAction,
  OwnedEvent,
  PeopleVisibility,
} from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import type { ComponentType } from "react";
import { ReportPanel } from "./report-panel";
import { RosterManager } from "./roster-manage";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import { EventForm } from "./event-form";
import { describeTime, fromInputTime, toInputTime } from "@jiaoji/web-kit/event/format";
import { Poster } from "./poster";
import { PosterDialog } from "./poster-dialog";
import { Input } from "./controls";
import { LoginPrompt } from "./shell";
import { api as eventApi } from "@jiaoji/api-client";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";

export function CreateEvent() {
  const [checked, setChecked] = useState<"loading" | "in" | "out">("loading");

  // 没登录就先让人登录，免得填完一长串才发现存不了
  useEffect(() => {
    api("/account/me").then(
      () => setChecked("in"),
      () => setChecked("out"),
    );
  }, []);

  if (checked === "loading") return <p role="status">正在加载…</p>;
  if (checked === "out") return <LoginPrompt returnTo="/organizer/new/form" />;
  return (
    <div className="ap-stack">
      <h1>创建活动</h1>
      <EventForm
        event={null}
        onSaved={(event) => window.location.assign(`/organizer/${event.id}`)}
      />
    </div>
  );
}

/**
 * 主办方的活动管理页：顶部是活动和常用操作，一行数字，左边成员，右边邀请和名单可见范围，最下面编辑活动信息。
 * 视觉跟工作台一致：彩光背景上的半透明卡片，不画重边框。
 */
export function ManageEvent({
  id,
  ActivityManager,
}: {
  id: string;
  ActivityManager: ComponentType<{ eventId: string }>;
}) {
  const [event, setEvent] = useState<OwnedEvent | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<OwnedEvent>(`/events/${id}`).then(setEvent, (failure) => {
        if (failure instanceof ApiFailure && failure.code === "unauthorized") setSignedOut(true);
        else setError(errorText(failure));
      }),
    [id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (signedOut) return <LoginPrompt returnTo={`/organizer/${id}`} />;
  if (error) {
    return (
      <p role="alert" className="ev-error">
        {error}
      </p>
    );
  }
  if (!event)
    return (
      <p role="status" className="ap-loading">
        正在加载…
      </p>
    );

  const published = event.status === "published";
  const time = describeTime(event.info.starts_at, event.info.ends_at);
  const capacity = event.info.capacity;

  return (
    <div className="ap-dash">
      <header className="ap-dash-head">
        <div className="ap-dash-title">
          <span className="ap-badge" data-state={published ? "active" : "draft"}>
            {published ? "已发布" : "草稿"}
          </span>
          <h1>{event.info.title || "还没起名字的活动"}</h1>
          <p>
            {[event.info.starts_at ? `${time.date} ${time.hours}` : "", event.info.location]
              .filter(Boolean)
              .join(" · ") || "时间和地点还没填"}
          </p>
        </div>
        {event.code && (
          <div className="ap-dash-actions">
            <a className="ev-ghost" href={`/e/${event.code}`}>
              查看主页
            </a>
            <button
              type="button"
              className="ev-ghost"
              onClick={async () => {
                try {
                  const [chat, account] = await Promise.all([
                    eventApi<{ id: string }>(`/events/${event.id}/conversation`, "POST"),
                    eventApi<{ id: string }>("/account/me"),
                  ]);
                  localStorage.setItem(
                    "jiaoji-event-chat-target",
                    JSON.stringify({
                      eventId: event.id,
                      conversationId: chat.id,
                      ask: "我想继续修改这场已发布的活动，请先读取当前活动内容。",
                    }),
                  );
                  localStorage.setItem(
                    `jiaoji-agent:event:${account.id}`,
                    JSON.stringify({ conversationId: chat.id, entries: [], round: 0 }),
                  );
                  window.location.assign("/organizer/new");
                } catch (failure) {
                  window.alert(failure instanceof Error ? failure.message : "打开活动对话失败");
                }
              }}
            >
              AI 对话修改
            </button>
            <PosterDialog title={event.info.title} label="分享海报" className="ev-primary">
              <Poster
                id="share"
                eventId={event.id}
                posterId={event.settings.poster_id}
                info={event.info}
                code={event.code}
                url={`${window.location.origin}/e/${event.code}`}
              />
            </PosterDialog>
          </div>
        )}
      </header>

      {published && (
        <div className="ap-stats">
          <div>
            <small>已报名</small>
            <b>{event.member_count}</b>
            <span>{capacity ? `名额 ${capacity} 人` : "不限名额"}</span>
          </div>
          <div data-alert={event.pending_count > 0 || undefined}>
            <small>待审批</small>
            <b>{event.pending_count}</b>
            <span>{event.join_policy === "approval" ? "报名需要你通过" : "凭邀请码直接加入"}</span>
          </div>
          <div>
            <small>邀请码</small>
            <b className="ap-stats-code">{event.code}</b>
            <span>印在海报和二维码上</span>
          </div>
        </div>
      )}

      {published && event.code ? (
        <div className="ap-dash-grid">
          <div className="act-list">
            <ActivityManager eventId={event.id} />
            <Members event={event} onChange={load} />
            <RosterManager eventId={event.id} code={event.code} />
            <ReportPanel
              eventId={event.id}
              version={`${event.member_count}-${event.pending_count}`}
            />
          </div>
          <aside className="ap-dash-side">
            <nav className="ap-settings-nav" aria-label="活动管理设置">
              <a href="#event-activities">现场</a>
              <a href="#event-members">成员</a>
              <a href="#event-roster">名单</a>
              <a href="#event-report">数据</a>
              <a href="#event-invite">邀请</a>
              <a href="#event-registration">报名</a>
              <a href="#event-content">活动内容</a>
              <a href="#event-announcement">公告</a>
              <a href="#event-visibility">名单权限</a>
            </nav>
            <SharePanel event={event} code={event.code} onChange={setEvent} />
            <Registration event={event} onChange={setEvent} />
            <Sections event={event} onChange={setEvent} />
            <Announcement event={event} onChange={setEvent} />
            <Visibility event={event} onChange={setEvent} />
          </aside>
        </div>
      ) : (
        <p className="ap-dash-note">填好必填项、发布之后，这里会出现邀请码、成员和报名情况。</p>
      )}

      <MoreActions event={event} onChange={setEvent} />

      <details className="ap-card ap-dash-edit" open={!published}>
        <summary>
          <b>编辑活动信息</b>
          <span>名称、简介、时间地点、报名方式和更多栏目</span>
        </summary>
        <EventForm event={event} onSaved={setEvent} />
      </details>
    </div>
  );
}

function SharePanel({
  event,
  code,
  onChange,
}: {
  event: OwnedEvent;
  code: string;
  onChange: (event: OwnedEvent) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  // 这个组件只在浏览器拿到数据后渲染，可以直接用当前来源
  const url = `${window.location.origin}/e/${code}`;

  async function reset() {
    try {
      onChange(await api<OwnedEvent>(`/events/${event.id}/code`, "POST"));
      setConfirming(false);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <section id="event-invite" className="ap-card ap-share">
      <h2>邀请别人参加</h2>
      <div className="ap-share-code">
        <span>{code}</span>
        <CopyButton value={code} />
      </div>
      <div className="ap-share-link">
        <span title={url}>{url}</span>
        <CopyButton value={url} label="复制链接" />
      </div>
      {confirming ? (
        <p className="ap-hint">
          换码后，旧链接和已经发出去的海报都会失效。
          <button type="button" className="ap-link" onClick={reset}>
            确认换码
          </button>
          <button type="button" className="ap-link" onClick={() => setConfirming(false)}>
            取消
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="ap-link ap-share-reset"
          onClick={() => setConfirming(true)}
        >
          换一个邀请码
        </button>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

const VISIBILITY: { value: PeopleVisibility; title: string; text: string }[] = [
  { value: "organizer", title: "只有我", text: "活动主页只显示人数" },
  { value: "members", title: "本场成员", text: "入场后能在主页看到都有谁" },
  { value: "public", title: "所有人", text: "拿到链接就能看到名单" },
];

/** 参加者名单给谁看。只能由主办方在这里点，AI 工具改不了 */
function Visibility({
  event,
  onChange,
}: {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
}) {
  const [saving, setSaving] = useState<PeopleVisibility | null>(null);
  const [error, setError] = useState("");

  async function choose(value: PeopleVisibility) {
    if (value === event.people_visibility) return;
    setSaving(value);
    setError("");
    try {
      onChange(await api<OwnedEvent>(`/events/${event.id}`, "PATCH", { people_visibility: value }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(null);
    }
  }

  return (
    <section id="event-visibility" className="ap-card ap-visibility">
      <h2>参加者名单给谁看</h2>
      <div role="radiogroup" aria-label="参加者名单给谁看">
        {VISIBILITY.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={event.people_visibility === option.value}
            disabled={saving !== null}
            onClick={() => choose(option.value)}
          >
            <b>{option.title}</b>
            <span>{saving === option.value ? "正在保存…" : option.text}</span>
          </button>
        ))}
      </div>
      <p className="ap-hint">名单里只有昵称，没有联系方式。未成年的参加者只对本场成员显示。</p>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

type Filter = "all" | "pending" | "removed";

const DUTY_LABELS: Record<EventDuty, string> = {
  admin: "管理员",
  staff: "工作人员",
  judge: "评委",
  guest: "嘉宾",
};

function Members({ event, onChange }: { event: OwnedEvent; onChange: () => void }) {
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

  /** 一次通过所有待审批的人；超过名额的会被服务端拒绝，到那里就停 */
  async function approveAll() {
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
  function exportCsv() {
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

  return (
    <section id="event-members" className="ap-card ap-people">
      <div className="ap-people-head">
        <h2>成员</h2>
        <button
          type="button"
          className="ap-link ap-export"
          onClick={exportCsv}
          disabled={!items?.length}
        >
          导出名单
        </button>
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
      </div>
      {counts.pending > 1 && filter === "pending" && (
        <div className="ap-bulk">
          <span>{counts.pending} 人在等你审批</span>
          <button
            type="button"
            className="ap-pill ap-pill-primary"
            onClick={() => void approveAll()}
          >
            全部通过
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {items && shown.length === 0 && (
        <p className="ap-empty">
          {filter === "pending"
            ? "没有等你审批的人。"
            : filter === "removed"
              ? "没有被移出的人。"
              : "还没有人报名。把邀请码或海报发出去吧。"}
        </p>
      )}
      {!items && <p className="ap-loading">正在加载成员…</p>}
      <ul className="ap-members">
        {shown.map((member) => (
          <li key={member.user_id} data-state={member.state}>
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
            {member.state === "active" && (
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
                            on
                              ? member.duties.filter((item) => item !== duty)
                              : [...member.duties, duty],
                          )
                        }
                      >
                        {DUTY_LABELS[duty]}
                      </button>
                    );
                  })}
                </span>
              </details>
            )}
            <span className="ap-member-actions">
              {member.state === "pending" && (
                <>
                  <button
                    type="button"
                    className="ap-pill ap-pill-primary"
                    onClick={() => act(member.user_id, "approve")}
                  >
                    通过
                  </button>
                  <button
                    type="button"
                    className="ap-pill"
                    onClick={() => act(member.user_id, "reject")}
                  >
                    拒绝
                  </button>
                </>
              )}
              {member.state === "active" &&
                (removing === member.user_id ? (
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
                ))}
              {member.state === "removed" && (
                <button
                  type="button"
                  className="ap-pill"
                  onClick={() => act(member.user_id, "approve")}
                >
                  放回来
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 报名设置：暂停、截止时间、审批方式、名额。改完立刻保存 */
function Registration({
  event,
  onChange,
}: {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [capacity, setCapacity] = useState(event.info.capacity ? String(event.info.capacity) : "");

  async function save(change: Record<string, unknown>) {
    setSaving(true);
    setError("");
    try {
      onChange(await api<OwnedEvent>(`/events/${event.id}`, "PATCH", change));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="event-registration" className="ap-card ap-registration">
      <h2>报名设置</h2>

      <div className="ap-switch-row">
        <div>
          <b>暂停报名</b>
          <small>
            {event.registration_paused
              ? "现在新的人报不了名，已报名的不受影响"
              : "打开后新的人暂时进不来"}
          </small>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={event.registration_paused}
          className="ap-switch"
          disabled={saving}
          onClick={() => void save({ registration_paused: !event.registration_paused })}
        >
          <i />
        </button>
      </div>

      <div className="ap-switch-row">
        <div>
          <b>需要我审批</b>
          <small>
            {event.join_policy === "approval"
              ? "报名的人先进待审批，你通过才算入场"
              : "凭邀请码直接加入"}
          </small>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={event.join_policy === "approval"}
          className="ap-switch"
          disabled={saving}
          onClick={() =>
            void save({ join_policy: event.join_policy === "approval" ? "open" : "approval" })
          }
        >
          <i />
        </button>
      </div>

      <p className="ap-hint">
        暂停报名控制能否继续报名，审批方式控制新报名是否需要你通过，两项设置可以同时生效。
      </p>

      <label className="ap-field-row">
        <span>名额</span>
        <span className="ap-inline">
          <Input
            type="number"
            min={1}
            max={5000}
            placeholder="不限"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
          <button
            type="button"
            className="ap-pill"
            disabled={
              saving || capacity === (event.info.capacity ? String(event.info.capacity) : "")
            }
            onClick={() => void save({ capacity: capacity ? Number(capacity) : null })}
          >
            保存
          </button>
        </span>
      </label>

      <label className="ap-field-row">
        <span>报名截止</span>
        <span className="ap-inline">
          <Input
            type="datetime-local"
            value={toInputTime(event.join_deadline)}
            onChange={(e) => void save({ join_deadline: fromInputTime(e.target.value) })}
          />
          {event.join_deadline && (
            <button
              type="button"
              className="ap-pill ap-pill-quiet"
              style={{ opacity: 1 }}
              onClick={() => void save({ join_deadline: null })}
            >
              不设
            </button>
          )}
        </span>
      </label>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

/** 板块设置：广场和相册开不开，谁能发帖。改完立刻保存；关掉只是不显示，之前的内容都保留 */
function Sections({
  event,
  onChange,
}: {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const { plaza, album } = event.settings;

  async function save(settings: EventSettingsEdit) {
    setSaving(true);
    setError("");
    try {
      onChange(await api<OwnedEvent>(`/events/${event.id}`, "PATCH", { settings }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="event-content" className="ap-card ap-registration">
      <h2>活动主页的板块</h2>

      <div className="ap-switch-row">
        <div>
          <b>广场</b>
          <small>
            {plaza.enabled
              ? "成员可以在广场发帖、评论、点赞"
              : "已关闭：主页上不显示，之前的帖子都保留"}
          </small>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={plaza.enabled}
          aria-label="广场"
          className="ap-switch"
          disabled={saving}
          onClick={() => void save({ plaza: { enabled: !plaza.enabled } })}
        >
          <i />
        </button>
      </div>

      {plaza.enabled && (
        <div className="ap-switch-row">
          <div>
            <b>只有我能发帖</b>
            <small>
              {plaza.posting === "organizer" ? "成员只能看、评论和点赞" : "所有成员都能发帖"}
            </small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={plaza.posting === "organizer"}
            aria-label="只有主办方能发帖"
            className="ap-switch"
            disabled={saving}
            onClick={() =>
              void save({
                plaza: { posting: plaza.posting === "organizer" ? "members" : "organizer" },
              })
            }
          >
            <i />
          </button>
        </div>
      )}

      {plaza.enabled && (
        <div className="ap-switch-row">
          <div>
            <b>相册</b>
            <small>{album.enabled ? "汇集广场里的图片" : "已关闭"}</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={album.enabled}
            aria-label="相册"
            className="ap-switch"
            disabled={saving}
            onClick={() => void save({ album: { enabled: !album.enabled } })}
          >
            <i />
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

/** 公告：显示在活动主页最上面，适合通知场地、时间的临时变化 */
function Announcement({
  event,
  onChange,
}: {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
}) {
  const [text, setText] = useState(event.announcement);
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");

  async function save() {
    setState("saving");
    setError("");
    try {
      onChange(
        await api<OwnedEvent>(`/events/${event.id}`, "PATCH", { announcement: text.trim() }),
      );
      setState("saved");
    } catch (failure) {
      setError(errorText(failure));
      setState("");
    }
  }

  return (
    <section id="event-announcement" className="ap-card">
      <h2>活动公告</h2>
      <textarea
        className="ap-textarea"
        rows={3}
        maxLength={500}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setState("");
        }}
        placeholder="例如：场地改到 3 号楼，周六 8:30 开始签到"
      />
      <div className="ap-buttons">
        <button
          type="button"
          className="ev-primary"
          disabled={state === "saving" || text.trim() === event.announcement}
          onClick={() => void save()}
        >
          {event.announcement ? "更新公告" : "发布公告"}
        </button>
        {event.announcement && (
          <button
            type="button"
            className="ap-link"
            onClick={() => {
              setText("");
              void api<OwnedEvent>(`/events/${event.id}`, "PATCH", { announcement: "" }).then(
                onChange,
                (f) => setError(errorText(f)),
              );
            }}
          >
            撤下
          </button>
        )}
        {state === "saved" && <span className="ap-ok">已显示在活动主页</span>}
      </div>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

/** 复制、提前结束、删除。都要再点一次确认 */
function MoreActions({
  event,
  onChange,
}: {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
}) {
  const [confirming, setConfirming] = useState<"" | "end" | "delete">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const published = event.status === "published";
  const { starts_at: start, ends_at: end } = event.info;
  const running =
    published &&
    !!start &&
    Date.parse(start) <= Date.now() &&
    (!end || Date.parse(end) > Date.now());

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      setConfirming("");
    }
  }

  // 结束、复制、删除只有创建者能做
  if (!event.is_owner) return null;

  return (
    <section className="ap-card ap-more">
      <h2>更多操作</h2>
      <ul>
        <li>
          <div>
            <b>复制成新活动</b>
            <small>内容、类型和报名方式带过去，日期和邀请码不带，成为一份新草稿</small>
          </div>
          <button
            type="button"
            className="ap-pill"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const copy = await api<OwnedEvent>(`/events/${event.id}/duplicate`, "POST");
                window.location.assign(`/organizer/${copy.id}`);
              })
            }
          >
            复制
          </button>
        </li>
        {running && (
          <li>
            <div>
              <b>提前结束活动</b>
              <small>把结束时间改成现在，报名随即关闭，活动进入“往期”</small>
            </div>
            {confirming === "end" ? (
              <span className="ap-confirm">
                <button
                  type="button"
                  className="ap-pill ap-pill-danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      onChange(await api<OwnedEvent>(`/events/${event.id}/end`, "POST")),
                    )
                  }
                >
                  确认结束
                </button>
                <button type="button" className="ap-pill" onClick={() => setConfirming("")}>
                  取消
                </button>
              </span>
            ) : (
              <button type="button" className="ap-pill" onClick={() => setConfirming("end")}>
                结束
              </button>
            )}
          </li>
        )}
        {!published && (
          <li>
            <div>
              <b>删除这份草稿</b>
              <small>删掉后找不回来。已发布的活动不能删除</small>
            </div>
            {confirming === "delete" ? (
              <span className="ap-confirm">
                <button
                  type="button"
                  className="ap-pill ap-pill-danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api(`/events/${event.id}`, "DELETE");
                      window.location.assign("/events");
                    })
                  }
                >
                  确认删除
                </button>
                <button type="button" className="ap-pill" onClick={() => setConfirming("")}>
                  取消
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="ap-pill ap-pill-quiet"
                style={{ opacity: 1 }}
                onClick={() => setConfirming("delete")}
              >
                删除
              </button>
            )}
          </li>
        )}
      </ul>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}
