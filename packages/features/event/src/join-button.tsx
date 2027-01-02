"use client";

import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@jiaoji/api-client";
import { refreshInvitation, rememberRosterLink, startFromInvite } from "./invite-route";

import { ReturnNeed } from "./enrollment/return-need";
import type { ReturningMember } from "./enrollment/answer-state";
import { EnrollmentStep } from "./enrollment/apply";
import { Pending } from "./enrollment/pending";

function joinLabel(event: PublicEvent, ended: boolean, state: MemberState | null) {
  if (state === "active") return "已报名";
  if (state === "removed") return "无法报名";
  if (ended) return "活动已结束";
  if (state === "pending") return "等待主办方通过";
  if (event.join_policy === "roster") return "登录后核验名单";
  if (event.registration === "paused") return "报名暂停中";
  if (event.registration === "closed") return "报名已截止";
  if (event.full) return "名额已满";
  return state === "left" ? "重新报名" : "立即报名";
}

function canApply(event: PublicEvent, ended: boolean, state: MemberState | null) {
  if (ended || state === "active" || state === "removed") return false;
  if (state === "pending") return true;
  if (event.join_policy === "roster") return !event.viewer;
  return !event.full && event.registration === "open";
}

function useRegistration(event: PublicEvent, ended: boolean) {
  const [state, setState] = useState<MemberState | null>(event.viewer?.state ?? null);
  const [returning, setReturning] = useState<ReturningMember>();
  const [showing, setShowing] = useState(false);
  const open = canApply(event, ended, state);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("join") || event.join_policy === "roster") return;
    url.searchParams.delete("join");
    window.history.replaceState(window.history.state, "", url);
    if (!event.viewer || !open || state === "pending" || event.viewer.role === "organizer") return;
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
    if (result.state !== "pending") throw new Error("暂时无法报名，请联系主办方。");
    setState(result.state);
  }
  const close = () => (returning ? refreshInvitation(event.code) : setShowing(false));
  return { open, state, start, confirm, showing, close, returning };
}

type Registration = ReturnType<typeof useRegistration>;

function InvitationSummary({ event }: { event: PublicEvent }) {
  return (
    <>
      <p>{event.info.title}</p>
      {event.viewer?.state === "left" && <p>你目前还没有入场，请按本场当前规则重新报名。</p>}
      <p>
        {event.join_policy === "approval" ? "提交后需要主办方通过。" : "确认后即可参加这场活动。"}
      </p>
    </>
  );
}

type DialogProps = { event: PublicEvent; registration: Registration };
function JoinContent({
  event,
  registration,
  busy,
  setBusy,
  applied,
}: DialogProps & { busy: boolean; setBusy: (busy: boolean) => void; applied: boolean }) {
  if (registration.returning)
    return (
      <ReturnNeed
        member={registration.returning}
        busy={busy}
        setBusy={setBusy}
        finish={registration.close}
      />
    );
  return registration.state === "pending" ? (
    <Pending code={event.code} busy={busy} setBusy={setBusy} applied={applied} />
  ) : (
    <>
      <div className="en-join-intro">
        <InvitationSummary event={event} />
      </div>
      <EnrollmentStep
        code={event.code}
        busy={busy}
        setBusy={setBusy}
        title={event.info.title}
        approval={event.join_policy === "approval"}
        label="确认报名"
        onContinue={registration.confirm}
      />
    </>
  );
}

function dialogTitle(registration: Registration, applied: boolean) {
  if (registration.returning) return "报名成功";
  if (registration.state !== "pending") return "报名参加";
  return applied ? "申请已提交" : "报名进度";
}

function JoinDialog({ event, registration }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [applied] = useState(registration.state !== "pending");
  const pending = registration.state === "pending";
  const title = dialogTitle(registration, applied);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="ev-dialog en-dialog en-admission"
      aria-labelledby="join-title"
      onClose={registration.close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <h3 id="join-title">{title}</h3>
      <JoinContent
        event={event}
        registration={registration}
        busy={busy}
        setBusy={setBusy}
        applied={applied}
      />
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

function AdmissionHint({
  event,
  ended,
  state,
}: {
  event: PublicEvent;
  ended: boolean;
  state: MemberState | null;
}) {
  const full =
    event.full &&
    !ended &&
    event.registration === "open" &&
    event.join_policy !== "roster" &&
    (!state || state === "left");

  return (
    <>
      {" "}
      {state === "removed" && (
        <p className="en-state" role="status">
          已被移出。请联系主办方恢复入场资格。
        </p>
      )}
      {full && (
        <p className="en-state" role="status">
          如有疑问请联系主办方，当前不自动候补。
        </p>
      )}
    </>
  );
}

function JoinControls({
  event,
  ended,
  registration,
  ready,
}: DialogProps & { ended: boolean; ready: boolean }) {
  const { state, open, start } = registration;
  const pending = state === "pending" && !ended;
  const label = joinLabel(event, ended, state);
  return (
    <>
      <button
        type="button"
        className="ev-primary"
        disabled={!open || !ready}
        title={pending ? "点击刷新审批进度" : undefined}
        onClick={pending ? () => refreshInvitation(event.code) : start}
      >
        {label}
      </button>
      {pending && (
        <button type="button" className="en-link" disabled={!ready} onClick={start}>
          我的申请
        </button>
      )}
      <AdmissionHint event={event} ended={ended} state={state} />
      {registration.showing && <JoinDialog event={event} registration={registration} />}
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
  if (event.viewer?.role === "organizer") {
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
