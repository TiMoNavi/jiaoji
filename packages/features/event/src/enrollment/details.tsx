"use client";

import { CloudState } from "@jiaoji/web-kit/sky";
import { useId, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { leaveEvent } from "./data";
import { RegistrationRecord } from "./apply";
import "./enrollment.css";

type ExitProps = {
  eventId: string;
  pending?: boolean;
  waitlisted?: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onLeave: () => void;
};

function useLeave({ eventId, pending, waitlisted, setBusy, onLeave }: ExitProps) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const label = waitlisted ? "退出候补" : pending ? "撤回申请" : "退出活动";
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await leaveEvent(eventId);
      onLeave();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return {
    confirm,
    error,
    label,
    submit,
    ask: () => setConfirm(true),
    cancel: () => {
      setError("");
      setConfirm(false);
    },
  };
}

type ConfirmationProps = Pick<ExitProps, "busy" | "pending" | "waitlisted"> &
  ReturnType<typeof useLeave>;

function ConfirmLeave({
  pending,
  waitlisted,
  error,
  busy,
  label,
  submit,
  cancel,
}: ConfirmationProps) {
  return (
    <section className="en-stack en-warning">
      <p>
        {waitlisted
          ? "退出后不再保留排队顺序。如果此时已补上名额，也会退出本场活动。"
          : pending
            ? "撤回后，如需参加必须重新报名。如果此时已通过审核，也会退出候补或本场活动。"
            : "退出后将失去本场资格和职责。再次报名要按当时规则入场，原职责不会恢复。"}
      </p>
      {error && (
        <p className="ev-error" role="alert">
          {error}
        </p>
      )}
      <div className="en-actions">
        <button type="button" className="ev-ghost" disabled={busy} onClick={cancel}>
          取消
        </button>
        <button
          type="button"
          className="ev-ghost en-danger"
          disabled={busy}
          onClick={() => void submit()}
        >
          {busy ? "处理中…" : "确认" + label}
        </button>
      </div>
    </section>
  );
}

export function Leave(props: ExitProps) {
  const state = useLeave(props);
  return state.confirm ? (
    <ConfirmLeave {...state} {...props} />
  ) : (
    <button type="button" className="en-link en-danger" disabled={props.busy} onClick={state.ask}>
      {state.label}
    </button>
  );
}

type DetailsProps = { eventId: string; ended?: boolean };

function DetailsBody({
  eventId,
  ended,
  busy,
  setBusy,
  close,
}: DetailsProps & Pick<ExitProps, "busy" | "setBusy"> & { close: () => void }) {
  return (
    <div className="en-stack en-personal">
      {ended ? (
        <CloudState>活动已结束。如需查看报名记录，请联系主办方。</CloudState>
      ) : (
        <RegistrationRecord key={eventId} eventId={eventId} busy={busy} setBusy={setBusy} />
      )}
      <div className="en-actions en-record-actions">
        <Leave
          eventId={eventId}
          busy={busy}
          setBusy={setBusy}
          onLeave={() => window.location.reload()}
        />
        <button type="button" className="ev-ghost" disabled={busy} onClick={close}>
          关闭
        </button>
      </div>
    </div>
  );
}
export function RegistrationPanel({ eventId, ended, back }: DetailsProps & { back: () => void }) {
  const [busy, setBusy] = useState(false);
  return <DetailsBody eventId={eventId} ended={ended} busy={busy} setBusy={setBusy} close={back} />;
}

export function EnrollmentDetails({ eventId, ended }: DetailsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const title = useId();
  return (
    <>
      <button
        type="button"
        className="en-link"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        我的报名
      </button>
      <dialog
        className="ev-dialog en-dialog"
        ref={dialog}
        aria-labelledby={title}
        onClose={() => setOpen(false)}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h3 id={title}>我的报名</h3>
        {open && (
          <DetailsBody
            eventId={eventId}
            ended={ended}
            busy={busy}
            setBusy={setBusy}
            close={() => dialog.current?.close()}
          />
        )}
      </dialog>
    </>
  );
}
