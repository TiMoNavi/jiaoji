"use client";

import { useEffect, useRef, useState } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { ContentReport, ContentReportQuery } from "@jiaoji/schema";
import {
  listReports,
  reasonNames,
  statusNames,
  targetNames,
} from "@jiaoji/web-kit/event/report-content";
import { ReviewDialog } from "./review";
import { usePlazaRefresh } from "../plaza-refresh";
import "./moderation.css";

type Scope = ContentReportQuery["scope"];
type Pages = { rows: ContentReport[]; posts: string | null; boards: string | null };
type Props = { eventId: string; scope: Scope };

async function nextPage({ eventId, scope }: Props, previous?: Pages): Promise<Pages> {
  const empty = { items: [], next_cursor: null };
  const [posts, boards] = await Promise.all([
    previous?.posts === null ? empty : listReports(eventId, "post", scope, previous?.posts),
    previous?.boards === null ? empty : listReports(eventId, "team", scope, previous?.boards),
  ]);
  const all = [...(previous?.rows ?? []), ...posts.items, ...boards.items];
  const distinct = new Map(all.map((item) => [item.target_kind + item.id, item]));
  const rows = [...distinct.values()].sort(
    (a, b) =>
      Number(b.status === "pending") - Number(a.status === "pending") ||
      Date.parse(b.created_at) - Date.parse(a.created_at),
  );
  return { rows, posts: posts.next_cursor, boards: boards.next_cursor };
}

function useReports(props: Props) {
  const [data, setData] = useState<Pages>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [review, setReview] = useState<ContentReport>();
  const request = useRef(0);
  function deny(text: string) {
    setReview(undefined);
    setData(undefined);
    setError(text);
  }
  async function reload(previous?: Pages) {
    const id = ++request.current;
    setBusy(true);
    setError("");
    if (!previous) setData(undefined);
    try {
      const next = await nextPage(props, previous);
      if (id === request.current) setData(next);
    } catch (failure) {
      if (id !== request.current) return;
      if (failure instanceof ApiFailure && ["forbidden", "unauthorized"].includes(failure.code))
        deny(errorText(failure));
      else setError(errorText(failure));
    } finally {
      if (id === request.current) setBusy(false);
    }
  }
  useEffect(() => {
    void reload();
    return () => {
      request.current++;
    };
  }, [props.eventId, props.scope]);
  return { data, busy, error, message, setMessage, review, setReview, reload, deny };
}

type View = ReturnType<typeof useReports>;

function settled(view: View, row: ContentReport) {
  view.setReview(undefined);
  view.setMessage(
    `${targetNames[row.target_kind]}${statusNames[row.status]}，处理结果将通过站内通知送达。`,
  );
  if (row.status === "hidden" && row.target_kind === "post") {
    window.dispatchEvent(
      new CustomEvent("jiaoji-post-hidden", {
        detail: { eventId: row.event_id, postId: row.target_id },
      }),
    );
  }
  void view.reload();
}

function Records({ view, manage }: { view: View; manage: boolean }) {
  if (!view.data) return null;
  if (!view.data.rows.length)
    return (
      <p className="pz-mod-empty">{manage ? "本场还没有收到举报。" : "你还没有提交过举报。"}</p>
    );
  return (
    <ul className="pz-mod-list">
      {view.data.rows.map((row) => (
        <li key={row.target_kind + row.id}>
          <span data-status={row.status}>{statusNames[row.status]}</span>
          <div>
            <strong>
              {targetNames[row.target_kind]} · {reasonNames[row.reason]}
            </strong>
            <time dateTime={row.created_at}>
              {new Date(row.created_at).toLocaleString("zh-CN", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
          </div>
          {manage && row.status === "pending" && (
            <button
              type="button"
              disabled={view.busy}
              aria-haspopup="dialog"
              onClick={() => view.setReview(row)}
            >
              核查
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Progress({ view }: { view: View }) {
  const { message, error, busy } = view;
  return (
    <>
      {message && (
        <p role="status" className="pz-mod-success">
          {message}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">正在读取举报记录…</p>}
    </>
  );
}

function useReportRefresh(eventId: string, view: View) {
  usePlazaRefresh(
    eventId,
    () => {
      view.setReview(undefined);
      view.setMessage("");
      void view.reload();
    },
    false,
  );
}

function Reports(props: Props) {
  const view = useReports(props);
  useReportRefresh(props.eventId, view);
  const manage = props.scope === "manage";
  const { data, busy, review, error, reload } = view;
  const title = manage ? "处理本场举报" : "我的举报";
  return (
    <section className="pz-mod" aria-label={title}>
      <div className="pz-mod-heading">
        <h2>{title}</h2>
        <button type="button" disabled={busy} onClick={() => void reload()}>
          {error ? "重试" : "刷新"}
        </button>
      </div>
      <p>
        {manage
          ? "核对帖子、队伍招募或项目描述后再决定。举报人只会收到处理结果。"
          : "仅你能在这里查看自己的举报，处理结果也会发到通知里。"}
      </p>
      <Progress view={view} />
      <Records view={view} manage={manage} />
      {(data?.posts || data?.boards) && (
        <button type="button" disabled={busy} onClick={() => void reload(data)}>
          加载更早的举报
        </button>
      )}
      {manage && review && (
        <ReviewDialog
          row={review}
          close={() => view.setReview(undefined)}
          denied={view.deny}
          resolved={(row) => settled(view, row)}
        />
      )}
    </section>
  );
}

export function ModerationPanel({ eventId }: { eventId: string }) {
  return <Reports key={eventId} eventId={eventId} scope="manage" />;
}

export function MyReports({ eventId }: { eventId: string }) {
  return <Reports key={eventId} eventId={eventId} scope="mine" />;
}

export function ReportHistory({ eventId }: { eventId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState(false);
  function open() {
    setActive(true);
    dialog.current?.showModal();
  }
  return (
    <>
      <button type="button" className="pz-link" aria-haspopup="dialog" onClick={open}>
        我的举报
      </button>
      <dialog
        ref={dialog}
        className="pz-my-reports"
        aria-label="我的举报"
        onClose={() => setActive(false)}
      >
        <button type="button" className="pz-link" onClick={() => dialog.current?.close()}>
          返回广场
        </button>
        {active && <MyReports eventId={eventId} />}
      </dialog>
    </>
  );
}
