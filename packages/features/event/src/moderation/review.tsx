"use client";

import { CloudState } from "@jiaoji/web-kit/sky";
import { useEffect, useId, useRef, useState } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { ContentReport } from "@jiaoji/schema";
import { reasonNames, reportRequestId, targetNames } from "@jiaoji/web-kit/event/report-content";
import { imageUrl } from "../plaza-api";
import { inspect, resolveReport, type Decision, type Preview } from "./api";

type Props = {
  row: ContentReport;
  close: () => void;
  resolved: (result: ContentReport) => void;
  denied: (message: string) => void;
};

function failure(error: unknown, props: Props, show: (message: string) => void) {
  const message = errorText(error);
  if (error instanceof ApiFailure && ["unauthorized", "forbidden"].includes(error.code))
    props.denied(message);
  else show(message);
}

function useInspection(props: Props) {
  const [preview, setPreview] = useState<Preview | null>();
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    const element = dialog.current!;
    if (!element.open) element.showModal();
    let current = true;
    inspect(props.row).then(
      (value) => {
        if (current) setPreview(value);
      },
      (error) => {
        if (current) failure(error, props, setError);
      },
    );
    return () => {
      current = false;
      active.current = false;
    };
  }, [props.row]);
  return { dialog, active, preview, setPreview, error, setError };
}

function useReview(props: Props) {
  const inspection = useInspection(props);
  const [choice, setChoice] = useState<{ decision: Decision; key: string }>();
  const [sending, setSending] = useState(false);
  function choose(decision: Decision) {
    if (sending || choice?.decision === decision) return;
    setChoice({ decision, key: reportRequestId() });
    inspection.setError("");
  }
  return { ...inspection, choice, setChoice, choose, sending, setSending };
}

type Review = ReturnType<typeof useReview>;

async function decide(props: Props, review: Review) {
  const { preview, sending, choice, active, setSending, setError } = review;
  if (!choice || sending || preview === undefined || (!preview && choice.decision === "keep"))
    return;
  setSending(true);
  setError("");
  try {
    const current = await inspect(props.row);
    if (!active.current) return;
    if (JSON.stringify(preview) !== JSON.stringify(current)) {
      review.setChoice(undefined);
      review.setPreview(current);
      setError("原内容有变化，请重新核对再决定。");
      return;
    }
    const result = await resolveReport(props.row, choice.decision, choice.key);
    if (active.current) props.resolved(result);
  } catch (error) {
    if (active.current) {
      review.setPreview(undefined);
      failure(error, props, (text) => setError(text + " 请回到列表刷新后再核查。"));
    }
  } finally {
    if (active.current) setSending(false);
  }
}

function Original({
  eventId,
  instanceId,
  preview,
}: {
  eventId: string;
  instanceId?: string;
  preview: Preview | null;
}) {
  if (!preview)
    return <p className="pz-mod-missing">原内容已不可见，无法保留。你可以按撤下处理这条举报。</p>;
  return (
    <div className="pz-mod-original">
      <strong>{preview.title}</strong>
      {preview.body && <p>{preview.body}</p>}
      {preview.images.map((id, index) => (
        <img key={id} src={imageUrl(eventId, id, instanceId)} alt={`原帖图片 ${index + 1}`} />
      ))}
    </div>
  );
}

function Decisions({ review }: { review: Review }) {
  const group = useId();
  const { choice, choose, preview, sending } = review;
  return (
    <fieldset disabled={sending}>
      <legend>核查后决定</legend>
      <label>
        <input
          type="radio"
          name={group}
          checked={choice?.decision === "hide"}
          onChange={() => choose("hide")}
        />
        撤下内容
      </label>
      <label>
        <input
          type="radio"
          name={group}
          disabled={!preview}
          checked={choice?.decision === "keep"}
          onChange={() => choose("keep")}
        />
        保留内容
      </label>
      {choice?.decision === "hide" && (
        <p>原入口和相关推荐将不再展示，针对同一内容的待处理举报也会结案。</p>
      )}
      {choice?.decision === "keep" && <p>原内容继续展示，本次举报将结案。</p>}
    </fieldset>
  );
}

function ReviewHeading({
  title,
  row,
  sending,
  close,
}: Pick<Props, "row" | "close"> & { title: string; sending: boolean }) {
  return (
    <>
      <div className="pz-mod-heading">
        <h3 id={title}>核查{targetNames[row.target_kind]}</h3>
        <button type="button" disabled={sending} onClick={close}>
          返回列表
        </button>
      </div>
      <p className="pz-mod-reason">举报原因 · {reasonNames[row.reason]}</p>
    </>
  );
}

function ReviewFeedback({ error }: Pick<Review, "error">) {
  return error ? (
    <CloudState compact role="alert" pose="find">
      {error}
    </CloudState>
  ) : null;
}

export function ReviewDialog(props: Props) {
  const review = useReview(props);
  const title = useId();
  const { row, close } = props;
  const { preview, dialog, choice, sending, error } = review;
  const loaded = preview !== undefined;
  return (
    <dialog
      ref={dialog}
      className="pz-mod-dialog"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!sending) close();
      }}
    >
      <ReviewHeading title={title} row={row} sending={sending} close={close} />
      {!loaded && !error && (
        <CloudState compact role="status">
          正在核对原内容…
        </CloudState>
      )}
      {loaded && <Original eventId={row.event_id} instanceId={row.instance_id} preview={preview} />}
      {loaded && <Decisions review={review} />}
      <ReviewFeedback error={error} />
      {loaded && (
        <button
          type="button"
          className="pz-mod-confirm"
          disabled={!choice || sending}
          onClick={() => void decide(props, review)}
        >
          {sending ? "正在确认…" : "确认处理并通知举报人"}
        </button>
      )}
    </dialog>
  );
}
