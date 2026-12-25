"use client";

import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, errorText } from "./api";

/** 主页底部的主按钮。加入活动只能由本人点“确认报名” */
export function JoinButton({ event, ended }: { event: PublicEvent; ended: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<MemberState | null>(event.viewer?.state ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const approval = event.join_policy === "approval";

  const listOnly = event.join_policy === "roster";
  const outside = state === null || state === "left";
  // 仅限名单：没登录的先去登录，登录后走旁边的名单核验
  const open = listOnly
    ? !ended && outside && !event.viewer
    : !ended && !event.full && event.registration === "open" && outside;

  // 登录回来后接着报名
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("join")) return;
    url.searchParams.delete("join");
    window.history.replaceState(null, "", url);
    if (event.viewer && open && event.viewer.role !== "organizer") dialog.current?.showModal();
  }, [event.viewer, open]);

  if (event.viewer?.role === "organizer") {
    return (
      <a className="ev-primary" href={`/organizer/${event.viewer.event_id}`}>
        管理活动
      </a>
    );
  }

  function start() {
    if (!event.viewer) {
      window.location.assign(`/start?code=${encodeURIComponent(event.code)}`);
      return;
    }
    setError("");
    dialog.current?.showModal();
  }

  async function confirm() {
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

  const label =
    state === "active"
      ? "已报名"
      : state === "pending"
        ? "等待主办方通过"
        : state === "removed"
          ? "无法报名"
          : ended
            ? "活动已结束"
            : listOnly
              ? event.viewer
                ? "仅限名单上的人"
                : "登录后核验名单"
              : event.registration === "paused"
                ? "报名暂停中"
                : event.registration === "closed"
                  ? "报名已截止"
                  : event.full
                    ? "名额已满"
                    : "立即报名";

  return (
    <>
      <button type="button" className="ev-primary" disabled={!open} onClick={start}>
        {label}
      </button>
      <dialog ref={dialog} className="ev-dialog" aria-labelledby="join-title">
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
      </dialog>
    </>
  );
}
