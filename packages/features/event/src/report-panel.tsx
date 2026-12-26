"use client";

/** 主办方的“数据”卡片：总数和可下载的表（18 第 6 节）。 */
import type { EventReport } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";

function useReport(eventId: string, version: string) {
  const [report, setReport] = useState<EventReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<EventReport>(`/reports/events/${eventId}`).then(setReport, (failure) =>
      setError(errorText(failure)),
    );
  }, [eventId, version]);
  return { report, error };
}

/** version：报名人数一变就换，卡片跟着重新取数 */
export function ReportPanel({ eventId, version }: { eventId: string; version: string }) {
  const { report, error } = useReport(eventId, version);
  return (
    <section className="act-card" id="event-report">
      <header>
        <h2>数据</h2>
      </header>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {report?.sections.map((section) => (
        <p key={section.title}>
          <b>{section.title}</b>{" "}
          {section.metrics.map((metric) => `${metric.label} ${metric.value}`).join(" · ")}
        </p>
      ))}
      {report && (
        <div className="act-row">
          {report.tables.map((name) => (
            <a
              key={name}
              className="ap-link"
              href={`/api/reports/events/${eventId}/export?table=${encodeURIComponent(name)}`}
              download
            >
              导出{name}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
