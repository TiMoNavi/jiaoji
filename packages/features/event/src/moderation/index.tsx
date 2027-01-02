"use client";

import { CloudState } from "@jiaoji/web-kit/sky";
import { useEffect, useRef, useState } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import {
  type ContentReport,
  type ContentReportQuery,
  type EventSettings,
  widgetEntries,
  widgetsOfKind,
  widgetId,
  originalWidgetId,
  originalSource,
} from "@jiaoji/schema";
import {
  listReports,
  reasonNames,
  statusNames,
  targetNames,
} from "@jiaoji/web-kit/event/report-content";
import { ReviewDialog } from "./review";
import { usePlazaRefresh } from "../plaza-refresh";
import { selectedPlaza, usePendingReport } from "../manage/report-requests";
import { useReload } from "../manage/live";
import { verifyCursors } from "./api";
import "./moderation.css";

type Scope = ContentReportQuery["scope"];
type Pages = { rows: ContentReport[]; posts: string | null; boards: string | null };
type Place = { eventId: string; instanceId?: string };
type Props = Place & { scope: Scope; noPosts?: boolean; revision?: number; onReview?: () => void };

async function nextPage(
  { eventId, scope, instanceId, noPosts }: Props,
  previous?: Pages,
): Promise<Pages> {
  const empty = { items: [], next_cursor: null };
  const [posts, boards] = await Promise.all([
    noPosts || previous?.posts === null
      ? empty
      : listReports(eventId, "post", scope, previous?.posts, instanceId),
    previous?.boards === null ? empty : listReports(eventId, "team", scope, previous?.boards),
  ]);
  if (previous && scope === "manage") await verifyCursors(previous);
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
      if (
        failure instanceof ApiFailure &&
        ["forbidden", "unauthorized", "not_found"].includes(failure.code)
      )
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
  }, [props.eventId, props.instanceId, props.noPosts, props.scope, props.revision]);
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

type RecordProps = { view: View; manage: boolean; onReview?: () => void };

function ReportTime({ row }: { row: ContentReport }) {
  return (
    <time dateTime={row.created_at}>
      {new Date(row.created_at).toLocaleString("zh-CN", {
        dateStyle: "medium",
        timeStyle: "short",
      })}
    </time>
  );
}

function Records({ view, manage, onReview }: RecordProps) {
  if (!view.data) return null;
  if (!view.data.rows.length)
    return (
      <CloudState className="pz-mod-empty" compact>
        {manage ? "这里还没有收到举报。" : "你还没有提交过举报。"}
      </CloudState>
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
            <ReportTime row={row} />
          </div>
          {manage && row.status === "pending" && (
            <button
              type="button"
              disabled={view.busy}
              aria-haspopup="dialog"
              onClick={() => {
                onReview?.();
                view.setReview(row);
              }}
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
        <CloudState compact role="status" pose="cheer" className="pz-mod-success">
          {message}
        </CloudState>
      )}
      {error && (
        <CloudState compact role="alert" pose="find">
          {error}
        </CloudState>
      )}
      {busy && (
        <CloudState compact role="status">
          正在读取举报记录…
        </CloudState>
      )}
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
      <Records view={view} manage={manage} onReview={props.onReview} />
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

type PlazaPickerProps = {
  entries: ReturnType<typeof widgetEntries>;
  id: string | undefined;
  select: (id: string) => void;
};

function PlazaPicker({ entries, id, select }: PlazaPickerProps) {
  if (entries.length < 2) return null;
  return (
    <label>
      要核查的广场
      <select value={id ?? ""} onChange={(event) => select(event.target.value)}>
        {!id && <option value="">请选择广场</option>}
        {entries.map((item, index) => (
          <option key={widgetId(item)} value={widgetId(item)}>
            {index + 1} · {item.title}
            {item.open ? "" : "（已关闭）"}
          </option>
        ))}
      </select>
    </label>
  );
}

type ModerationProps = {
  eventId: string;
  settings?: EventSettings;
  revision?: number;
};

export function ModerationPanel({ eventId, settings, revision }: ModerationProps) {
  const provider = originalSource("posting");
  const entries = settings ? widgetsOfKind(widgetEntries(settings), provider) : [];
  const [choice, select] = useState<string>();
  const ids = entries.map(widgetId);
  const { data, error, refresh, loading } = usePendingReport(eventId, ids, false);
  const automatic = choice === undefined && ids.length > 1;
  useReload(automatic ? (revision ?? 0) : 0, refresh);
  const id = selectedPlaza(ids, originalWidgetId(provider), choice, data?.instanceId);
  return (
    <>
      <PlazaPicker entries={entries} id={id} select={select} />
      {automatic && error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={refresh}>
            重试
          </button>
        </p>
      )}
      {automatic && loading ? (
        <CloudState compact role="status">
          正在核对各广场的待处理举报…
        </CloudState>
      ) : (
        <Reports
          key={[eventId, id].join("/")}
          eventId={eventId}
          scope="manage"
          noPosts={!!settings && !id}
          instanceId={id}
          revision={revision}
          onReview={() => select(id ?? "")}
        />
      )}
    </>
  );
}

export function MyReports(props: Place) {
  return <Reports key={[props.eventId, props.instanceId].join("/")} {...props} scope="mine" />;
}

export function ReportHistory({ eventId, instanceId }: Place) {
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
        {active && <MyReports eventId={eventId} instanceId={instanceId} />}
      </dialog>
    </>
  );
}
