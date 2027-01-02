"use client";
import { useEffect, useState } from "react";
import type { TeamView } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { ReportContent } from "@jiaoji/web-kit/event/report-content";
import { useAct } from "./teams/actions";
import { TeamForm, ApplyForm } from "./teams/forms";
import { activityHref, stageOf, teammateLink, myTeam } from "./activity-state";
import { Confirm, Gaps, Heading } from "./activity-controls";
import type { Team, BlockProps } from "./activity-types";

export { BoardBlock } from "./teams/project-board";

type TeamProps = BlockProps<Team> & { applicationId?: string; onHandled?: () => void };

function useTeamList(props: TeamProps) {
  const { eventId, activity, onChange, organizer, ended } = props;
  const mutation = useAct(eventId, activity.id, onChange);
  const [creating, setCreating] = useState(false);
  const { teams, my_team_id, applied } = activity.data;
  const own = myTeam(activity);
  const [account, setAccount] = useState("");
  // 主办方身份也能看申请名单。管理员兼队员时不能据此推断他是队长。
  useEffect(() => {
    if (!organizer || !own || own.hidden) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
    void api<{ id: string }>("/account/me", "GET", undefined, signal).then(
      ({ id }) => {
        if (!controller.signal.aborted) setAccount(id);
      },
      () => {
        if (!controller.signal.aborted) setAccount("unavailable");
      },
    );
    return () => controller.abort();
  }, [organizer, own?.id, own?.hidden]);
  const leading = organizer ? own?.leader_id === account : own?.applicants !== undefined;
  const active = stageOf(activity, ended) === "active";
  const priority = (team: TeamView) =>
    team.id === my_team_id ? 0 : applied.includes(team.id) ? 1 : team.recruitment_open ? 2 : 3;
  const sorted = teams.toSorted((a, b) => priority(a) - priority(b));
  return { props, ...mutation, own, leading, active, creating, setCreating, sorted, account };
}
type TeamState = ReturnType<typeof useTeamList>;
type CardProps = { state: TeamState; team: TeamView };

export function TeamBlock(props: TeamProps) {
  const state = useTeamList(props);
  const { activity } = props;
  const { active, own, sorted, alert, account } = state;
  if (own?.hidden && !activity.open)
    return (
      <>
        {alert}
        <Hidden state={state} team={own} />
      </>
    );
  const hint = active
    ? `每队最多 ${activity.config.max_size} 人，只能加入一支队伍。`
    : "组队已结束，可以查看队伍和申请结果。";
  return (
    <>
      <Heading {...props} summary={hint} />
      {!own && active && <Creation state={state} />}
      {alert}
      {account === "unavailable" && (
        <p className="ac-error" role="alert">
          暂时无法核实队长身份，请刷新页面后再试。
        </p>
      )}
      {!sorted.length && (
        <p className="ac-empty">{active ? "还没有队伍，可以先写下招募方向。" : "暂无队伍记录。"}</p>
      )}
      <div className="ac-cards">
        {sorted.map((team) => (
          <TeamCard key={team.id} team={team} state={state} />
        ))}
      </div>
    </>
  );
}
function Hidden({ state, team }: CardProps) {
  return (
    <article className="ac-card" data-mine="true">
      <h3>队伍招募已撤下</h3>
      <p>你仍在队伍中，可以自行退出。</p>
      <Leave state={state} team={team} />
    </article>
  );
}
function TeamCard({ state, team }: CardProps) {
  const {
    props: { eventId, activity, ended },
    own,
    active,
  } = state;
  const mine = team.id === own?.id;
  const find = teammateLink(eventId, activity, team, ended);
  if (team.hidden) return mine ? <Hidden team={team} state={state} /> : null;
  const recruiting = active && team.recruitment_open && team.remaining > 0;
  return (
    <article className="ac-card" data-mine={mine} data-ac-target={team.id} tabIndex={-1}>
      <div className="ac-title">
        <h3>{team.name}</h3>
        {mine && (
          <span className="ac-badge" data-active="true">
            我的队伍
          </span>
        )}
      </div>
      <p className="ac-meta">
        {team.members.length} / {activity.config.max_size} 人 ·{" "}
        {recruiting ? `还缺 ${team.remaining} 人` : team.remaining <= 0 ? "已满员" : "已停止招募"}
      </p>
      {team.recruiting && <p>{team.recruiting}</p>}
      <Gaps gaps={team.gaps} />
      <Members team={team} />
      <ApplicationResult state={state} team={team} />
      {find && (
        <a className={team.applicants?.length ? "ac-secondary" : "ac-primary"} href={find}>
          按缺口找队友
        </a>
      )}
      {mine ? <Membership state={state} team={team} /> : <Application state={state} team={team} />}
      {!mine && (
        <ReportContent eventId={eventId} kind="team" activityId={activity.id} targetId={team.id} />
      )}
    </article>
  );
}

function focusApplication(node: HTMLElement | null) {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: "center" });
}

// 兼任管理员的队长需要等待身份确认，申请行真正出现时再定位。
function applicationTarget(state: TeamState, id?: string) {
  if (!id || id !== state.props.applicationId) return {};
  return { "data-ac-target": id, tabIndex: -1, ref: focusApplication };
}

function ApplicationResult({ state, team }: CardProps) {
  const result = team.my_application;
  if (!result || result.status === "pending") return null;
  return (
    <p className="ac-muted" {...applicationTarget(state, result.id)}>
      {result.status === "accepted" ? "入队申请已通过。" : "本次入队申请未通过。"}
    </p>
  );
}

function Application({ state, team }: CardProps) {
  const [show, toggle] = useState(false);
  const {
    own,
    act,
    busy,
    active,
    props: { activity },
  } = state;
  if (own) return null;
  const pending = activity.data.applied.includes(team.id);
  const rejected = team.my_application?.status === "rejected";
  if (pending) return <Pending state={state} team={team} />;
  const available = active && team.recruitment_open && team.remaining > 0;
  return (
    <>
      {available &&
        (show ? (
          <ApplyForm initial={team} act={act} busy={busy} close={() => toggle(false)} />
        ) : (
          <button
            type="button"
            className="ac-secondary"
            disabled={busy}
            onClick={() => toggle(true)}
          >
            {rejected ? "重新申请" : "申请加入"}
          </button>
        ))}
    </>
  );
}
function Membership({ state, team }: CardProps) {
  const [editing, edit] = useState(false);
  const {
    leading,
    active,
    busy,
    act,
    props: { items, activity },
  } = state;
  const board = items.find(
    (item) => item.open && item.kind === "board" && item.links.teams === activity.id,
  );
  return (
    <>
      {leading && <Applicants state={state} team={team} />}
      {leading && editing && active && (
        <TeamForm initial={team} act={act} busy={busy} close={() => edit(false)} />
      )}
      <div className="ac-actions">
        {board && (
          <a className="ac-secondary" href={activityHref(state.props.code, board)}>
            查看团队作品
          </a>
        )}
        {active && leading && !editing && (
          <button type="button" className="ac-link" onClick={() => edit(true)}>
            编辑招募
          </button>
        )}
        {active && <Leave state={state} team={team} />}
      </div>
      {active && leading && <TeamOptions state={state} team={team} />}
    </>
  );
}

function Leave({ state, team }: CardProps) {
  const next =
    state.leading && !team.hidden
      ? team.members.find((person) => person.user_id !== team.leader_id)
      : null;
  const detail = team.hidden
    ? "退出后将不再保留队员身份。"
    : next
      ? `退出后，${next.display_name} 将成为队长。`
      : team.members.length === 1
        ? "退出后队伍将解散。"
        : "退出后将不能再修改团队作品。";
  return (
    <Confirm
      label="退出队伍"
      question={detail}
      disabled={state.busy}
      onConfirm={() => void state.act("leave", { team_id: team.id }, "已退出队伍")}
    />
  );
}
function Applicants({ state, team }: CardProps) {
  if (!team.applicants?.length) return null;
  return (
    <section className="ac-applicants">
      <h4>入队申请 · {team.applicants.length}</h4>
      {team.applicants.map((person) => (
        <Applicant
          key={person.application_id ?? person.user_id}
          state={state}
          team={team}
          person={person}
        />
      ))}
    </section>
  );
}

type ApplicantProps = CardProps & { person: NonNullable<TeamView["applicants"]>[number] };

function Applicant({ state, team, person }: ApplicantProps) {
  const { act, busy, active, props } = state;
  async function decide(action: "accept" | "reject") {
    const message = action === "accept" ? "已同意入队" : "已拒绝申请";
    const success = await act(action, decision(team.id, person), message);
    if (success && props.applicationId && props.applicationId === person.application_id)
      props.onHandled?.();
  }
  return (
    <div {...applicationTarget(state, person.application_id)}>
      <b>{person.display_name}</b>
      {person.note && <p>{person.note}</p>}
      {active && (
        <div className="ac-actions">
          <button
            type="button"
            className="ac-primary"
            disabled={busy || !team.recruitment_open || team.remaining <= 0}
            onClick={() => void decide("accept")}
          >
            同意入队
          </button>
          <button
            type="button"
            className="ac-link"
            disabled={busy}
            onClick={() => void decide("reject")}
          >
            拒绝
          </button>
        </div>
      )}
    </div>
  );
}

function TeamOptions({ state, team }: CardProps) {
  const { act, busy } = state;
  return (
    <details className="ac-options">
      <summary>管理队员</summary>
      {team.members
        .filter((person) => person.user_id !== team.leader_id)
        .map((person) => (
          <div className="ac-actions" key={person.user_id}>
            <span>{person.display_name}</span>
            <Confirm
              label="移出"
              question={`确定将${person.display_name}移出队伍？`}
              disabled={busy}
              onConfirm={() =>
                void act("remove", { team_id: team.id, user_id: person.user_id }, "已移出队员")
              }
            />
          </div>
        ))}
      <Confirm
        label="解散队伍"
        disabled={busy}
        question="解散后全体成员都会离队，团队作品将不能修改。"
        onConfirm={() => void act("disband", { team_id: team.id }, "队伍已解散")}
      />
    </details>
  );
}

function Creation({ state }: { state: TeamState }) {
  const { creating, setCreating, busy, act } = state;
  const pending = state.props.activity.data.applied.length;
  return creating ? (
    <>
      <TeamForm act={act} busy={busy} close={() => setCreating(false)} />
      {pending > 0 && <p className="ac-warning">建队后将撤回你发出的 {pending} 条入队申请。</p>}
    </>
  ) : (
    <div className="ac-actions">
      <button className="ac-primary" type="button" onClick={() => setCreating(true)}>
        建一支队伍
      </button>
      {pending > 0 && <span className="ac-muted">已申请 {pending} 支队伍，等待队长处理</span>}
    </div>
  );
}

function Members({ team }: { team: TeamView }) {
  return (
    <p className="ac-members">
      {team.members
        .map(
          (person) => person.display_name + (person.user_id === team.leader_id ? "（队长）" : ""),
        )
        .join("、")}
    </p>
  );
}

function Pending({ state: { active, busy, act }, team }: CardProps) {
  return (
    <div className="ac-actions">
      <span>已申请 · {active ? "待队长处理" : "组队已截止"}</span>
      {active && (
        <button
          type="button"
          className="ac-link"
          disabled={busy}
          onClick={() => void act("withdraw", { team_id: team.id }, "已撤回申请")}
        >
          撤回申请
        </button>
      )}
    </div>
  );
}

function decision(
  team_id: string,
  { user_id, application_id }: NonNullable<TeamView["applicants"]>[number],
) {
  return { team_id, user_id, application_id };
}
