"use client";

import { useEffect, useState } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { OwnedEvent, RegistrationForm, RegistrationFormChange } from "@jiaoji/schema";
import { formProblem } from "./answers";
import { changeForm, loadForm } from "./data";
import { Questions } from "./questions";
import { ReviewAnswers } from "./review";
import "./enrollment.css";

type Props = { event: OwnedEvent };

function forEditing(form: RegistrationForm | null): RegistrationFormChange {
  return {
    version: form?.version ?? 0,
    enabled: form?.enabled ?? false,
    questions: form?.questions ?? [],
  };
}

function useCurrentForm(eventId: string) {
  const [form, setForm] = useState<RegistrationForm | null>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    loadForm(eventId).then(
      (result) => {
        if (current) setForm(result.form);
      },
      (failure) => {
        if (current) setError(errorText(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [eventId, retry]);
  function reread() {
    setForm(undefined);
    setError("");
    setRetry(retry + 1);
  }
  return { form, setForm, error, setError, reread };
}
function useManager(eventId: string) {
  const current = useCurrentForm(eventId);
  const { reread, setError } = current;
  const [draft, setDraft] = useState<RegistrationFormChange>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  function reload() {
    reread();
    setMessage("");
    setDraft(undefined);
    setStale(false);
  }
  function edit(change?: RegistrationFormChange) {
    setDraft(change);
    setMessage("");
    setError("");
  }
  return {
    ...current,
    eventId,
    draft,
    message,
    busy,
    stale,
    edit,
    reload,
    setBusy,
    setMessage,
    setStale,
  };
}
type Manager = ReturnType<typeof useManager>;

async function save(manager: Manager) {
  const { eventId, draft, busy, setError, setBusy, setForm, edit, setMessage, setStale } = manager;
  if (!draft || busy) return;
  const problem = formProblem(draft);
  if (problem) return setError(problem);
  setError("");
  setBusy(true);
  try {
    const { form } = await changeForm(eventId, draft);
    if (!form) throw new Error("没有收到保存结果，请重新读取报名题。");
    setForm(form);
    edit();
    setMessage("第 " + form.version + " 版已保存。");
  } catch (failure) {
    if (failure instanceof ApiFailure) {
      if (failure.code === "version_conflict") setStale(true);
      if (["unauthorized", "forbidden", "gone"].includes(failure.code)) {
        edit();
        setForm(undefined);
      }
    }
    setError(errorText(failure));
  } finally {
    setBusy(false);
  }
}

function Edit({ manager }: { manager: Manager }) {
  const { draft, busy, edit, stale, reload } = manager;
  if (!draft) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(manager);
      }}
    >
      <fieldset className="en-fields" disabled={busy}>
        <Questions draft={draft} change={edit} />
        <p className="en-muted">保存会生成新版本，保留旧版答卷。新必答题可能需要待审批的人补填。</p>
        {stale ? (
          <button type="button" className="ev-ghost" onClick={reload}>
            放弃本次修改，读取最新版
          </button>
        ) : (
          <div className="en-actions">
            <button type="button" className="ev-ghost" onClick={() => edit()}>
              取消
            </button>
            <button type="submit" className="ev-primary">
              {busy ? "保存中…" : "保存报名题"}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

function FormStatus({ form }: { form: RegistrationForm | null }) {
  if (!form) return <p>尚未启用。可以添加短文本、单选和多选题。</p>;
  const active = form.questions.filter((q) => q.active);
  return (
    <p>
      第 {form.version} 版 · {form.enabled ? "已启用" : "已停用"} · {active.length} 题，其中{" "}
      {active.filter((q) => q.required).length} 题必答
    </p>
  );
}

function ManageQuestions({ manager, ended }: { manager: Manager; ended: boolean }) {
  const { form, error, reload, draft, edit } = manager;
  return (
    <>
      {" "}
      {form === undefined ? (
        error ? (
          <button type="button" className="en-link" onClick={reload}>
            重试读取报名题
          </button>
        ) : (
          <p role="status">正在读取报名题…</p>
        )
      ) : (
        <>
          <FormStatus form={form} />
          {ended ? (
            <p className="en-muted">活动已结束，报名题不再开放填写。</p>
          ) : draft ? (
            <Edit manager={manager} />
          ) : (
            <div className="en-actions">
              <button type="button" className="ev-ghost" onClick={() => edit(forEditing(form))}>
                {form ? "编辑报名题" : "设置报名题"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
function CurrentManager({ event }: Props) {
  const manager = useManager(event.id);
  const { form, error, message } = manager;
  const ended =
    event.status === "published" &&
    !!event.info.ends_at &&
    Date.parse(event.info.ends_at) <= Date.now();
  return (
    <section id="event-questions" className="ap-card en-manager en-stack">
      <div className="en-toolbar">
        <h2>报名题</h2>
        {form && <ReviewAnswers eventId={event.id} />}
      </div>
      <ManageQuestions manager={manager} ended={ended} />
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

export function RegistrationFormManager(props: Props) {
  return <CurrentManager key={props.event.id} {...props} />;
}
