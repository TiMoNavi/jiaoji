import { useState } from "react";
import type { TeamView } from "@jiaoji/schema";
import { ApplyForm } from "../../teams/forms";
import type { CardProps, TeamState } from "./member";
function focusApplication(node: HTMLElement | null) {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: "center" });
}

// 兼任管理员的队长需要等待身份确认，申请行真正出现时再定位。
function applicationTarget(state: TeamState, id?: string) {
  if (!id || id !== state.props.applicationId) return {};
  return { "data-ac-target": id, tabIndex: -1, ref: focusApplication };
}

export function ApplicationResult({ state, team }: CardProps) {
  const result = team.my_application;
  if (!result || result.status === "pending") return null;
  return (
    <p className="ac-muted" {...applicationTarget(state, result.id)}>
      {result.status === "accepted" ? "入队申请已通过。" : "本次入队申请未通过。"}
    </p>
  );
}

export function Application({ state, team }: CardProps) {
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
export function Applicants({ state, team }: CardProps) {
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
