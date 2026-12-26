"use client";

/** 组队和项目看板：成员用的部分。 */
import type { ActivityView, TeamView } from "@jiaoji/schema";
import { useState, type FormEvent } from "react";
import { activityAction } from "./activity-api";
import { EntryFiles, useEntryFiles } from "./activity-files";
import { errorText } from "@jiaoji/api-client";

type TeamActivity = Extract<ActivityView, { kind: "team" }>;
type BoardActivity = Extract<ActivityView, { kind: "board" }>;

/** 做一个动作、刷新、出错时提示 */
function useAct(eventId: string, activityId: string, onChange: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: string, input: unknown) {
    setBusy(true);
    setError("");
    try {
      await activityAction(eventId, activityId, action, input);
      await onChange();
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const alert = error && (
    <p role="alert" className="ev-error">
      {error}
    </p>
  );
  return { act, busy, alert };
}

type Act = ReturnType<typeof useAct>["act"];

const closed = (open: boolean, closesAt: string | null) =>
  !open || (closesAt !== null && Date.parse(closesAt) < Date.now());

const deadline = (closesAt: string | null) =>
  closesAt &&
  `截止：${new Date(closesAt).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}`;

export function TeamBlock({
  eventId,
  activity,
  onChange,
}: {
  eventId: string;
  activity: TeamActivity;
  onChange: () => Promise<unknown>;
}) {
  const { act, busy, alert } = useAct(eventId, activity.id, onChange);
  const [creating, setCreating] = useState(false);
  const { teams, my_team_id, applied } = activity.data;
  const locked = closed(activity.open, activity.config.closes_at);
  const sorted = [...teams].sort(
    (a, b) => Number(b.id === my_team_id) - Number(a.id === my_team_id),
  );
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      <p className="act-hint">
        每队最多 {activity.config.max_size} 人。建队或申请后，本场成员能看到你的昵称。
        {deadline(activity.config.closes_at)}
      </p>
      {!my_team_id && !locked && !creating && (
        <div className="act-add">
          <button type="button" className="ev-primary" onClick={() => setCreating(true)}>
            建一支队伍
          </button>
          <a className="ev-ghost" href="/find">
            让 AI 帮我找队友
          </a>
        </div>
      )}
      {creating && !my_team_id && (
        <TeamForm
          busy={busy}
          submit="建队"
          onCancel={() => setCreating(false)}
          onSubmit={async (fields) => {
            if (await act("create", fields)) setCreating(false);
          }}
        />
      )}
      {sorted.length === 0 && <p>还没有队伍。</p>}
      {sorted.map((team) => (
        <TeamCard
          key={team.id}
          team={team}
          act={act}
          busy={busy}
          locked={locked}
          mine={team.id === my_team_id}
          joined={my_team_id !== null}
          applied={applied.includes(team.id)}
          full={team.members.length >= activity.config.max_size}
        />
      ))}
      {alert}
    </div>
  );
}

function TeamForm({
  initial,
  submit,
  busy,
  onSubmit,
  onCancel,
}: {
  initial?: { name: string; recruiting: string };
  submit: string;
  busy: boolean;
  onSubmit: (fields: { name: string; recruiting: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [recruiting, setRecruiting] = useState(initial?.recruiting ?? "");
  return (
    <form
      className="act-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ name, recruiting });
      }}
    >
      <label>
        <span>队名</span>
        <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        <span>想找什么样的人</span>
        <input value={recruiting} maxLength={200} onChange={(e) => setRecruiting(e.target.value)} />
      </label>
      <div>
        <button type="submit" className="ev-primary" disabled={busy || !name.trim()}>
          {submit}
        </button>
        <button type="button" className="ev-ghost" onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  );
}

function TeamCard({
  team,
  act,
  busy,
  locked,
  mine,
  joined,
  applied,
  full,
}: {
  team: TeamView;
  act: Act;
  busy: boolean;
  locked: boolean;
  mine: boolean;
  joined: boolean;
  applied: boolean;
  full: boolean;
}) {
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  // 只有队长（和主办方）拿得到申请名单；本人是队长时才给同意、拒绝
  const leading = mine && team.applicants !== undefined;
  const team_id = team.id;
  return (
    <section className="act-team" data-mine={mine || undefined}>
      <b>
        {team.name}
        {mine && <em>我的队伍</em>}
      </b>
      {team.recruiting && <p>招募：{team.recruiting}</p>}
      <p className="act-hint">
        {team.members
          .map((m) => (m.user_id === team.leader_id ? `${m.display_name}（队长）` : m.display_name))
          .join("、")}
      </p>
      {leading &&
        team.applicants!.map((person) => (
          <div key={person.user_id} className="act-rows-line">
            <span>
              {person.display_name} 申请加入{person.note && `：${person.note}`}
            </span>
            <span>
              <button
                type="button"
                className="ap-link"
                disabled={busy || locked || full}
                onClick={() => void act("accept", { team_id, user_id: person.user_id })}
              >
                同意
              </button>
              <button
                type="button"
                className="ap-link"
                disabled={busy || locked}
                onClick={() => void act("reject", { team_id, user_id: person.user_id })}
              >
                拒绝
              </button>
            </span>
          </div>
        ))}
      {editing && (
        <TeamForm
          initial={team}
          submit="保存"
          busy={busy}
          onCancel={() => setEditing(false)}
          onSubmit={async (fields) => {
            if (await act("update", { team_id, ...fields })) setEditing(false);
          }}
        />
      )}
      {!locked && (
        <div className="act-add">
          {leading && !editing && (
            <button type="button" className="ap-link" onClick={() => setEditing(true)}>
              修改
            </button>
          )}
          {mine && (
            <button
              type="button"
              className="ap-link"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`退出“${team.name}”？`)) void act("leave", { team_id });
              }}
            >
              退出队伍
            </button>
          )}
          {!joined && !applied && !full && (
            <>
              <input
                aria-label={`给“${team.name}”的留言`}
                placeholder="留言：你能做什么"
                maxLength={100}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                type="button"
                className="ev-ghost"
                disabled={busy}
                onClick={() => void act("apply", { team_id, note })}
              >
                申请加入
              </button>
            </>
          )}
          {applied && (
            <button
              type="button"
              className="ap-link"
              disabled={busy}
              onClick={() => void act("withdraw", { team_id })}
            >
              已申请，撤回
            </button>
          )}
          {!joined && full && <span className="act-hint">已满员</span>}
        </div>
      )}
    </section>
  );
}

export function BoardBlock({
  eventId,
  activity,
  onChange,
}: {
  eventId: string;
  activity: BoardActivity;
  onChange: () => Promise<unknown>;
}) {
  const { act, busy, alert } = useAct(eventId, activity.id, onChange);
  const [editing, setEditing] = useState(false);
  const { entries, by_team } = activity.data;
  const mine = entries.find((entry) => entry.mine);
  const attached = useEntryFiles(eventId, activity.id, entries.length);
  const locked = closed(activity.open, activity.config.closes_at);
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      <p className="act-hint">
        {by_team ? "按队伍提交，队里任何人都能修改。" : "每人提交一个项目。"}
        本场成员都能看到。{deadline(activity.config.closes_at)}
      </p>
      {!locked && !editing && (
        <div className="act-add">
          <button type="button" className="ev-primary" onClick={() => setEditing(true)}>
            {mine ? "修改我的项目" : "提交项目"}
          </button>
        </div>
      )}
      {editing && !locked && (
        <EntryForm
          initial={mine}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSubmit={async (fields) => {
            if (await act("submit", fields)) setEditing(false);
          }}
        />
      )}
      {entries.length === 0 && <p>还没有项目。</p>}
      {entries.map((entry) => (
        <section key={entry.id} className="act-team" data-mine={entry.mine || undefined}>
          <b>{entry.title}</b>
          <p className="act-hint">
            {entry.by}
            {entry.team_id && `（${entry.members.map((m) => m.display_name).join("、")}）`}
          </p>
          {entry.summary && <p>{entry.summary}</p>}
          <EntryFiles
            base={attached.base}
            entryId={entry.id}
            files={attached.files.filter((file) => file.entry_id === entry.id)}
            canUpload={entry.mine && !locked}
            onChange={attached.load}
          />
          <div className="act-add">
            {entry.url && (
              <a className="ap-link" href={entry.url} target="_blank" rel="noopener noreferrer">
                打开链接
              </a>
            )}
            {entry.mine && !locked && (
              <button
                type="button"
                className="ap-link"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`撤回“${entry.title}”？`)) {
                    void act("remove", { entry_id: entry.id });
                  }
                }}
              >
                撤回
              </button>
            )}
          </div>
        </section>
      ))}
      {alert}
    </div>
  );
}

type Fields = { title: string; summary: string; url: string };

function EntryForm({
  initial,
  busy,
  onSubmit,
  onCancel,
}: {
  initial?: Fields;
  busy: boolean;
  onSubmit: (fields: Fields) => Promise<void>;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<Fields>({
    title: initial?.title ?? "",
    summary: initial?.summary ?? "",
    url: initial?.url ?? "",
  });
  const input = (key: keyof Fields, label: string, max: number) => (
    <label>
      <span>{label}</span>
      <input
        value={fields[key]}
        maxLength={max}
        onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <form
      className="act-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ ...fields, url: fields.url.trim() });
      }}
    >
      {input("title", "项目名称", 40)}
      {input("summary", "一段说明", 500)}
      {input("url", "链接（http 开头，可不填）", 300)}
      <div>
        <button type="submit" className="ev-primary" disabled={busy || !fields.title.trim()}>
          提交
        </button>
        <button type="button" className="ev-ghost" onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  );
}
