"use client";

import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { refreshInvitation, rememberRosterLink, startFromInvite } from "./invite-route";

function joinLabel(event: PublicEvent, ended: boolean, state: MemberState | null) {
  if (state === "active") return "已报名";
  if (state === "removed") return "无法报名";
  if (ended) return "活动已结束";
  if (state === "pending") return "等待主办方通过";
  if (event.join_policy === "roster") return "登录后核验名单";
  if (event.registration === "paused") return "报名暂停中";
  if (event.registration === "closed") return "报名已截止";
  return event.full ? "名额已满" : "立即报名";
}

function canApply(event: PublicEvent, ended: boolean, state: MemberState | null) {
  if (ended || state === "active" || state === "removed") return false;
  if (state === "pending") return true;
  if (event.join_policy === "roster") return !event.viewer;
  return !event.full && event.registration === "open";
}

function useRegistration(event: PublicEvent, ended: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<MemberState | null>(event.viewer?.state ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const approval = event.join_policy === "approval";

  const open = canApply(event, ended, state);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("join") || event.join_policy === "roster") return;
    url.searchParams.delete("join");
    window.history.replaceState(window.history.state, "", url);
    if (!event.viewer || !open || state === "pending" || event.viewer.role === "organizer") return;
    if (!rememberRosterLink(event.code)) dialog.current?.showModal();
  }, [event, open, state]);

  function start() {
    if (!event.viewer) return startFromInvite(event.code);
    if (state === "pending") return refreshInvitation(event.code);
    setError("");
    dialog.current?.showModal();
  }

  const confirm = () => submitRegistration(event, { setBusy, setError, setState, setDone });
  return { code: event.code, dialog, open, state, busy, error, done, approval, start, confirm };
}

type RegistrationActions = {
  setBusy: (value: boolean) => void;
  setError: (value: string) => void;
  setDone: (value: boolean) => void;
  setState: (value: MemberState) => void;
};

async function submitRegistration(
  event: PublicEvent,
  { setBusy, setError, setDone, setState }: RegistrationActions,
) {
  setBusy(true);
  setError("");
  try {
    const result = await api<{ state: MemberState }>(
      `/invites/${event.code}/join`,
      "POST",
      undefined,
      AbortSignal.timeout(15000),
    );
    if (result.state === "active") return refreshInvitation(event.code);
    if (result.state !== "pending") return setError("暂时无法报名，请联系主办方。");
    setState(result.state);
    setDone(true);
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "unauthorized") {
      startFromInvite(event.code);
      return;
    }
    setError(errorText(failure));
  } finally {
    setBusy(false);
  }
}

type Registration = ReturnType<typeof useRegistration>;
function Confirmation({ registration, event }: { registration: Registration; event: PublicEvent }) {
  const { done, approval, error } = registration;
  return (
    <>
      <h3 id="join-title">{done ? "申请已提交" : "报名参加"}</h3>
      <p>
        {done
          ? "等待主办方通过。刷新进度，获批后即可进入这场活动。"
          : approval
            ? `${event.info.title}。提交后需要主办方通过。`
            : `${event.info.title}。确认后就算报名成功。`}
      </p>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </>
  );
}

function ConfirmationButtons({ registration }: { registration: Registration }) {
  const { dialog, done, busy, confirm } = registration;
  return (
    <div className="ev-dialog-row">
      <button
        type="button"
        className="ev-ghost"
        disabled={busy}
        onClick={() => dialog.current?.close()}
      >
        {done ? "关闭" : "取消"}
      </button>
      {done ? (
        <a className="ev-primary" href={`/e/${registration.code}`}>
          刷新进度
        </a>
      ) : (
        <button type="button" className="ev-primary" disabled={busy} onClick={confirm}>
          {busy ? "提交中…" : "确认报名"}
        </button>
      )}
    </div>
  );
}

function JoinDialog({ event, registration }: { event: PublicEvent; registration: Registration }) {
  return (
    <dialog
      ref={registration.dialog}
      className="ev-dialog"
      aria-labelledby="join-title"
      onCancel={(e) => {
        if (registration.busy) e.preventDefault();
      }}
    >
      <Confirmation event={event} registration={registration} />
      <ConfirmationButtons registration={registration} />
    </dialog>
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
  const { state, open, start } = registration;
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
  const label = joinLabel(event, ended, state);
  return (
    <>
      <button
        type="button"
        className="ev-primary"
        disabled={!open || !ready}
        title={state === "pending" ? "点击刷新审批进度" : undefined}
        onClick={start}
      >
        {label}
      </button>
      <JoinDialog event={event} registration={registration} />
    </>
  );
}
