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
  const [message, notify] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [eventId]);
  async function download(table: string, filename = table + ".csv") {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    notify("");
    try {
      const file = await reportCsv(eventId, table, controller.signal);
      if (!controller.signal.aborted) {
        save(file, filename);
        notify("已请求下载" + filename + "，请查看浏览器的下载记录。");
      }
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
  return { busy, download, error, expired, message };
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
  if (!tables.length) return <p>目前没有可以导出的明细。</p>;
  return (
    <div className="org-stack">
      <h3>导出明细</h3>
      <small>按表下载 CSV。请在活动结束后 30 天内导出所需明细，妥善保存报名资料。</small>
      <div className="org-row">
        {tables.map((name) => (
          <button
            key={name}
            type="button"
            className="ev-ghost"
            disabled={files.busy}
            onClick={() => void files.download(name)}
          >
            导出{name}
          </button>
        ))}
      </div>
      {files.busy && <p role="status">正在核对权限并准备文件…</p>}
      {files.message && <p role="status">{files.message}</p>}
    </div>
  );
}

function Summary({ report }: { report: EventReport }) {
  if (!report.sections.length) return <p>暂时没有可统计的记录，稍后可以刷新。</p>;
  return (
    <>
      <p className="org-muted">
        见面反馈按人去重。未回答单独计算，人数过少或可以反推出个人选择时隐藏细项。
      </p>
      <div className="org-report">
        {report.sections.map((section, index) => (
          <section key={index}>
            <h3>{section.title}</h3>
            <dl>
              {section.metrics.map(({ label, value }, i) => (
                <div key={i}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {!section.metrics.length && <small>暂时没有汇总</small>}
          </section>
        ))}
      </div>
    </>
  );
}

function CurrentReport({ eventId, refresh }: { eventId: string; refresh: () => void }) {
  const { report, error, deny } = useReport(eventId);
  const files = useReportDownload(eventId, deny);
  return (
    <section className="act-card org-stack" id="event-report">
      <header>
        <h2>数据与导出</h2>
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
      {report && <Summary report={report} />}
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
