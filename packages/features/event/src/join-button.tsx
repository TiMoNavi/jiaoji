"use client";

import { Cloud, Island, skyStyle } from "@jiaoji/web-kit/sky";
import { waitlistEnabled, type MemberState, type PublicEvent } from "@jiaoji/schema";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@jiaoji/api-client";
import { refreshInvitation, rememberRosterLink, startFromInvite } from "./invite-route";

import { ReturnNeed } from "./enrollment/return-need";
import type { ReturningMember } from "./enrollment/answer-state";
import { EnrollmentStep } from "./enrollment/apply";
import { Pending } from "./enrollment/pending";
import { canApply, joinHint, joinLabel, signupHint, waiting } from "./invitation-state";

function useRegistration(event: PublicEvent, ended: boolean) {
  const [state, setState] = useState<MemberState | null>(event.viewer?.state ?? null);
  const [returning, setReturning] = useState<ReturningMember>();
  const [showing, setShowing] = useState(false);
  const open = canApply(event, ended, state);
  const hint = joinHint(event, ended, state);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("join") || event.join_policy === "roster") return;
    url.searchParams.delete("join");
    window.history.replaceState(window.history.state, "", url);
    if (!event.viewer || !open || waiting(state) || event.viewer.role === "organizer") return;
    if (!rememberRosterLink(event.code)) setShowing(true);
  }, [event, open, state]);
  function start() {
    if (!event.viewer) return startFromInvite(event.code);
    setShowing(true);
  }
  async function confirm(repeat?: ReturningMember) {
    const result = await api<{ state: MemberState }>(
      "/invites/" + event.code + "/join",
      "POST",
      undefined,
      AbortSignal.timeout(15000),
    );
    if (result.state === "active" && repeat) return setReturning(repeat);
    if (result.state === "active") return refreshInvitation(event.code);
    if (!waiting(result.state)) throw new Error("暂时无法报名，请联系主办方。");
    setState(result.state);
  }
  function close() {
    if (returning || (waiting(state) && state !== event.viewer?.state))
      return refreshInvitation(event.code);
    setShowing(false);
  }
  return { open, hint, state, start, confirm, showing, close, returning };
}

type Registration = ReturnType<typeof useRegistration>;

function InvitationSummary({ event, hint }: { event: PublicEvent; hint?: string }) {
  const art = event.artwork;
  return (
    <div className="en-join-intro">
      {art && !event.settings.poster_id ? (
        <Island art={art} className="sky-float" />
      ) : (
        <Cloud pose="hi" className="sky-float" />
      )}
      <p>{event.info.title}</p>
      {hint && <p>{hint}</p>}
      <p>{signupHint(event)}</p>
    </div>
  );
}

type DialogProps = { event: PublicEvent; registration: Registration };
function JoinContent({
  event,
  registration,
  busy,
  setBusy,
}: DialogProps & { busy: boolean; setBusy: (busy: boolean) => void }) {
  if (registration.returning)
    return (
      <ReturnNeed
        member={registration.returning}
        busy={busy}
        setBusy={setBusy}
        finish={registration.close}
      />
    );
  return waiting(registration.state) ? (
    <Pending
      queueEnabled={waitlistEnabled(event.info)}
      code={event.code}
      busy={busy}
      setBusy={setBusy}
      waitlisted={registration.state === "waitlisted"}
    />
  ) : (
    <>
      <InvitationSummary event={event} hint={registration.hint} />
      <EnrollmentStep
        code={event.code}
        busy={busy}
        setBusy={setBusy}
        title={event.info.title}
        reapplyHint={registration.hint}
        approval={event.join_policy === "approval"}
        label={joinLabel(event, false, registration.state)}
        onContinue={registration.confirm}
      />
    </>
  );
}

function dialogTitle(registration: Registration, applied: boolean) {
  if (registration.returning) return "报名成功";
  if (registration.state === "waitlisted") return applied ? "已排入候补" : "候补进度";
  if (registration.state !== "pending") return "报名参加";
  return applied ? "申请已提交" : "报名进度";
}

function JoinDialog({ event, registration }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [applied] = useState(!waiting(registration.state));
  const pending = waiting(registration.state);
  const title = dialogTitle(registration, applied);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="ev-dialog en-dialog en-admission"
      style={event.artwork && skyStyle(event.artwork)}
      aria-labelledby="join-title"
      onClose={registration.close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <h3 id="join-title">{title}</h3>
      <JoinContent event={event} registration={registration} busy={busy} setBusy={setBusy} />
      <div className="ev-dialog-row">
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          {pending ? "关闭" : "取消"}
        </button>
      </div>
    </dialog>
  );
}

function JoinControls({
  event,
  ended,
  registration,
  ready,
}: DialogProps & { ended: boolean; ready: boolean }) {
  const { state, open, start, hint } = registration;
  const label = joinLabel(event, ended, state);
  return (
    <>
      <button type="button" className="ev-primary" disabled={!open || !ready} onClick={start}>
        {label}
      </button>
      {hint && (
        <p className="en-state" role="status">
          {hint}
        </p>
      )}
      {!ended && registration.showing && <JoinDialog event={event} registration={registration} />}
    </>
  );
}
// HTML 先于交互脚本到达，按钮准备好响应前不接受首次点击。
const subscribe = () => () => undefined;

/** 普通报名必须本人确认，仅名单则引导核验。 */
export function JoinButton({ event, ended }: { event: PublicEvent; ended: boolean }) {
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const registration = useRegistration(event, ended);
  const { state } = registration;
  if (event.status === "cancelled" || event.status === "draft") return null;
  if (event.viewer?.role === "organizer" && event.viewer.event_id) {
    return (
      <a className="ev-primary" href={`/organizer/${event.viewer.event_id}`}>
        管理活动
      </a>
    );
  }
  // 登录后仅限名单场次以核验按钮代替普通报名，不能在满员或暂停时挡住直通。
  if (
    event.join_policy === "roster" &&
    event.viewer &&
    !ended &&
    (state === null || state === "left")
  ) {
    return null;
  }
  return <JoinControls event={event} ended={ended} registration={registration} ready={ready} />;
}
