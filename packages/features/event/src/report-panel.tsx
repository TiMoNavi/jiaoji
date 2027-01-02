"use client";

import type { EventReport } from "@jiaoji/schema";
import { useState, useEffect, useRef } from "react";
import { api, ApiFailure, errorText, reportCsv } from "@jiaoji/api-client";

function save(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 每次点击都由服务端重新核对管理身份和资料期限。切换活动后不再下载上一场的数据。 */
export function useReportDownload(eventId: string, deny: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [eventId]);
  async function download(table: string, filename = table + ".csv") {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const file = await reportCsv(eventId, table, controller.signal);
      if (!controller.signal.aborted) save(file, filename);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiFailure) {
        if (["unauthorized", "forbidden", "not_found"].includes(failure.code))
          return deny(failure.message);
        if (failure.code === "gone") setExpired(true);
      }
      setError(errorText(failure));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return { busy, download, error, expired };
}

type Result = { report?: EventReport; error?: string };

function useReport(eventId: string) {
  const [result, setResult] = useState<Result>({});
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]);
    api<EventReport>("/reports/events/" + eventId, "GET", undefined, signal).then(
      (report) => {
        if (!controller.signal.aborted) setResult({ report });
      },
      (failure) => {
        if (!controller.signal.aborted) setResult({ error: errorText(failure) });
      },
    );
    return () => controller.abort();
  }, [eventId]);
  return { ...result, deny: (error: string) => setResult({ error }) };
}

function Downloads({
  tables,
  files,
}: {
  tables: string[];
  files: ReturnType<typeof useReportDownload>;
}) {
  if (files.expired) return null;
  return (
    <div className="act-row">
      {tables.map((name) => (
        <button
          key={name}
          type="button"
          className="ap-link"
          disabled={files.busy}
          onClick={() => void files.download(name)}
        >
          导出{name}
        </button>
      ))}
    </div>
  );
}

function CurrentReport({ eventId, refresh }: { eventId: string; refresh: () => void }) {
  const { report, error, deny } = useReport(eventId);
  const files = useReportDownload(eventId, deny);
  return (
    <section className="act-card" id="event-report">
      <header>
        <h2>数据</h2>
        <button type="button" className="ap-link" onClick={refresh}>
          {error ? "重试" : "刷新数据"}
        </button>
      </header>
      {(error || files.error) && (
        <p role="alert" className="ev-error">
          {error || files.error}
        </p>
      )}
      {!report && !error && <p role="status">正在读取汇总…</p>}
      {report?.sections.map((section) => (
        <p key={section.title}>
          <b>{section.title}</b>{" "}
          {section.metrics.map((metric) => metric.label + " " + metric.value).join(" · ")}
        </p>
      ))}
      {report && <Downloads tables={report.tables} files={files} />}
    </section>
  );
}

/** 立即卸载旧版统计，并中止仍在等待的请求，避免串场或显示已撤权的数据。 */
export function ReportPanel({ eventId, version }: { eventId: string; version: string }) {
  const [attempt, retry] = useState(0);
  return (
    <CurrentReport
      key={eventId + ":" + version + ":" + attempt}
      eventId={eventId}
      refresh={() => retry((value) => value + 1)}
    />
  );
}
