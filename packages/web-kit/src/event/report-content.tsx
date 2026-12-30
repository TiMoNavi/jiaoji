"use client";

import { errorText } from "@jiaoji/api-client";
import { Flag } from "lucide-react";
import type { ContentReport, ContentReportReason } from "@jiaoji/schema";
import { useId, useRef, useState } from "react";
import {
  reasonNames,
  reportRequestId,
  sendReport,
  statusNames,
  targetNames,
  type ReportTarget,
} from "./report-service";
import "./report-content.css";

export * from "./report-service";

function useSubmission(target: ReportTarget) {
  const [choice, setChoice] = useState<ContentReportReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ContentReport | null>(null);
  const key = useRef<string | null>(null);

  function choose(reason: ContentReportReason) {
    if (busy || choice === reason) return;
    key.current = null;
    setError("");
    setChoice(reason);
  }

  async function submit() {
    if (busy || !choice || result) return;
    setBusy(true);
    setError("");
    try {
      key.current ??= reportRequestId();
      setResult(await sendReport(target, choice, key.current));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { choice, busy, error, result, choose, submit };
}

type Submission = ReturnType<typeof useSubmission>;

function Choices({ submission }: { submission: Submission }) {
  const group = useId();
  return (
    <fieldset disabled={submission.busy}>
      <legend>举报原因</legend>
      {(Object.keys(reasonNames) as ContentReportReason[]).map((reason) => (
        <label key={reason}>
          <input
            type="radio"
            name={group}
            checked={submission.choice === reason}
            onChange={() => submission.choose(reason)}
          />
          {reasonNames[reason]}
        </label>
      ))}
    </fieldset>
  );
}

function SubmitContent({ submission }: { submission: Submission }) {
  const { result, busy, choice, error, submit } = submission;
  if (result)
    return (
      <p role="status" className="jj-report-receipt">
        {result.status === "pending"
          ? "已交给本场管理者，处理结果会发到通知里。"
          : "本次举报" + statusNames[result.status]}
      </p>
    );
  return (
    <>
      <p>只有本场管理者能处理，不会公开你的身份。</p>
      <Choices submission={submission} />
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        disabled={busy || !choice}
        className="jj-report-submit"
        onClick={() => void submit()}
      >
        {busy ? "正在提交…" : "提交举报"}
      </button>
    </>
  );
}

function ReportButton({ target }: { target: ReportTarget }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const submission = useSubmission(target);
  return (
    <>
      <button
        type="button"
        className="jj-report-trigger"
        aria-haspopup="dialog"
        onClick={(event) => {
          event.stopPropagation();
          dialog.current?.showModal();
        }}
      >
        <Flag size={15} aria-hidden="true" />
        {submission.result ? "已举报" : "举报"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        className="jj-report-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="jj-report-heading">
          <h3 id={title}>举报{targetNames[target.kind]}</h3>
          <button type="button" onClick={() => dialog.current?.close()}>
            {submission.result ? "完成" : "关闭"}
          </button>
        </div>
        <SubmitContent submission={submission} />
      </dialog>
    </>
  );
}

export function ReportContent(target: ReportTarget) {
  const board = target.kind === "post" ? target.instanceId : target.activityId;
  return (
    <ReportButton
      key={[target.eventId, target.kind, board, target.targetId].join("/")}
      target={target}
    />
  );
}
