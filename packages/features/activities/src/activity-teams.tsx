"use client";

/** 组队和项目看板：成员用的部分。 */
import type { TeamView } from "@jiaoji/schema";
import { useState, type FormEvent } from "react";
import { useAct, closed, deadline } from "./teams/actions";
import type { Team } from "./activity-types";

export { BoardBlock } from "./teams/project-board";

type Act = ReturnType<typeof useAct>["act"];
type TeamProps = {
  eventId: string;
  activity: Team;
  onChange: () => Promise<unknown>;
};

export function TeamBlock({ eventId, activity, onChange }: TeamProps) {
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
      {!my_team_id && !locked && !creating && renderStartTeam(() => setCreating(true))}
      {creating && !my_team_id && renderCreationForm(busy, act, () => setCreating(false))}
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

function renderStartTeam(start: () => void) {
  return (
    <div className="act-add">
      <button type="button" className="ev-primary" onClick={start}>
        建一支队伍
      </button>
      <a className="ev-ghost" href="/find">
        让 AI 帮我找队友
      </a>
    </div>
  );
}

function renderCreationForm(busy: boolean, act: Act, close: () => void) {
  return (
    <TeamForm
      busy={busy}
      submit="建队"
      onCancel={close}
      onSubmit={async (fields) => {
        if (await act("create", fields)) close();
      }}
    />
  );
}

type TeamFormProps = {
  initial?: { name: string; recruiting: string };
  submit: string;
  busy: boolean;
  onSubmit: (fields: { name: string; recruiting: string }) => Promise<void>;
  onCancel: () => void;
};
function TeamForm({ initial, submit, busy, onSubmit, onCancel }: TeamFormProps) {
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

type TeamCardProps = {
  team: TeamView;
  act: Act;
  busy: boolean;
  locked: boolean;
  mine: boolean;
  joined: boolean;
  applied: boolean;
  full: boolean;
};
function useTeamCard(props: TeamCardProps) {
  const { team, mine } = props;
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  // 只有队长（和主办方）拿得到申请名单；本人是队长时才给同意、拒绝
  const leading = mine && team.applicants !== undefined;
  const team_id = team.id;
  return { props, note, setNote, editing, setEditing, leading, team_id };
}

type TeamState = ReturnType<typeof useTeamCard>;

function TeamCard(props: TeamCardProps) {
  const state = useTeamCard(props);
  const { team, mine, busy, act, locked } = props;
  const { leading, editing, setEditing, team_id } = state;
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
      {leading && renderApplicants(state)}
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
      {!locked && renderMembership(state)}
    </section>
  );
}

function renderApplicants({ props: { team, busy, locked, full, act }, team_id }: TeamState) {
  return team.applicants!.map((person) => (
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
  ));
}

function renderMembership(state: TeamState) {
  const {
    editing,
    setEditing,
    leading,
    team_id,
    props: { team, busy, act, mine, joined, applied, full },
  } = state;
  return (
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
      {!joined && !applied && !full && renderApplication(state)}
      {applied && renderWithdrawal(state)}
      {!joined && full && <span className="act-hint">已满员</span>}
    </div>
  );
}

function renderApplication({ props: { team, busy, act }, team_id, note, setNote }: TeamState) {
  return (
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
  );
}

function renderWithdrawal({ props: { act, busy }, team_id }: TeamState) {
  return (
    <button
      type="button"
      className="ap-link"
      disabled={busy}
      onClick={() => void act("withdraw", { team_id })}
    >
      已申请，撤回
    </button>
  );
}
