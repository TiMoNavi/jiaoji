"use client";

import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";

function joinLabel(event: PublicEvent, ended: boolean, state: MemberState | null) {
  return state === "active"
    ? "已报名"
    : state === "pending"
      ? "等待主办方通过"
      : state === "removed"
        ? "无法报名"
        : ended
          ? "活动已结束"
          : event.registration === "paused"
            ? "报名暂停中"
            : event.registration === "closed"
              ? "报名已截止"
              : event.full
                ? "名额已满"
                : "立即报名";
}

function useRegistration(event: PublicEvent, ended: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<MemberState | null>(event.viewer?.state ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const approval = event.join_policy === "approval";

  const open =
    !ended && !event.full && event.registration === "open" && (state === null || state === "left");

  // 登录回来后接着报名
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("join")) return;
    url.searchParams.delete("join");
    window.history.replaceState(null, "", url);
    if (event.viewer && open && event.viewer.role !== "organizer") dialog.current?.showModal();
  }, [event.viewer, open]);
  function start() {
    if (!event.viewer) {
      window.location.assign(`/start?code=${encodeURIComponent(event.code)}`);
      return;
    }
    setError("");
    dialog.current?.showModal();
  }
  const confirm = () => submitRegistration(event, { setBusy, setError, setState, setDone });
  return { dialog, open, state, busy, error, done, approval, start, confirm };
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
    const result = await api<{ state: MemberState }>(`/invites/${event.code}/join`, "POST");
    setState(result.state);
    setDone(true);
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "unauthorized") {
      window.location.assign(`/start?code=${encodeURIComponent(event.code)}`);
      return;
    }
    setError(errorText(failure));
  } finally {
    setBusy(false);
  }
}

type Registration = ReturnType<typeof useRegistration>;
function Confirmation({ registration, event }: { registration: Registration; event: PublicEvent }) {
  const { state, done, approval, error } = registration;
  return (
    <>
      <h3 id="join-title">
        {done ? (state === "pending" ? "申请已提交" : "报名成功") : "报名参加"}
      </h3>
      <p>
        {done
          ? state === "pending"
            ? "主办方通过后，这场活动会出现在你的活动列表里。"
            : "这场活动已经加入你的活动列表。"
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
      <button type="button" className="ev-ghost" onClick={() => dialog.current?.close()}>
        {done ? "关闭" : "取消"}
      </button>
      {done ? (
        <a className="ev-primary" href="/events">
          看我的活动
        </a>
      ) : (
        <button type="button" className="ev-primary" disabled={busy} onClick={confirm}>
          {busy ? "提交中…" : "确认报名"}
        </button>
      )}
    </div>
  );
}

/** 主页底部的主按钮。加入活动只能由本人点“确认报名” */
export function JoinButton({ event, ended }: { event: PublicEvent; ended: boolean }) {
  const registration = useRegistration(event, ended);
  const { dialog, state, open, start } = registration;
  if (event.viewer?.role === "organizer") {
    return (
      <a className="ev-primary" href={`/organizer/${event.viewer.event_id}`}>
        管理活动
      </a>
    );
  }
  const label = joinLabel(event, ended, state);
  return (
    <>
      <button type="button" className="ev-primary" disabled={!open} onClick={start}>
        {label}
      </button>
      <dialog ref={dialog} className="ev-dialog" aria-labelledby="join-title">
        <Confirmation event={event} registration={registration} />
        <ConfirmationButtons registration={registration} />
      </dialog>
    </>
  );
}
