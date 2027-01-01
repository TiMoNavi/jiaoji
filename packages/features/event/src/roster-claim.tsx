"use client";

/** 参与者认领名单上的自己：核验 → 看一眼带出的资料 → 本人确认。 */
import { CloudState, PropIcon, skyStyle } from "@jiaoji/web-kit/sky";
import {
  joinOptions,
  type PublicEvent,
  type RosterClaimResult,
  type RosterMethod,
  type RosterPrefill,
} from "@jiaoji/schema";
import { useRef, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { acceptsRegistration, joinLabel, waiting } from "./invitation-state";
import { METHOD_NAMES } from "./roster-data";
import { MissingMethod } from "./roster-availability";
import { ReturnNeed } from "./enrollment/return-need";
import type { ReturningMember } from "./enrollment/answer-state";
import { clearRosterLink, refreshInvitation } from "./invite-route";
import { useRosterLookup } from "./roster-lookup";

import { EnrollmentStep } from "./enrollment/apply";
import { RosterPrefillForm } from "./roster-prefill";

function useClaimRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, setBusy, error, run, clearError: () => setError("") };
}

function useClaimForm(event: PublicEvent) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lookup = useRosterLookup(event, dialog);
  const [studentId, setStudentId] = useState("");
  const [secret, setSecret] = useState("");
  const [result, setResult] = useState<RosterClaimResult | null>(null);
  const [prefill, setPrefill] = useState<RosterPrefill | null>(null);
  const [saved, setSaved] = useState(false);
  const [returning, setReturning] = useState<ReturningMember>();
  const [needsForm, setNeedsForm] = useState(false);
  const request = useClaimRequest();
  return {
    dialog,
    ...lookup,
    studentId,
    setStudentId,
    secret,
    setSecret,
    result,
    setResult,
    prefill,
    setPrefill,
    saved,
    setSaved,
    ...request,
    returning,
    setReturning,
    needsForm,
    setNeedsForm,
  };
}

type ClaimForm = ReturnType<typeof useClaimForm>;

async function verify(event: PublicEvent, form: ClaimForm, returning?: ReturningMember) {
  const { method, studentId, secret, token } = form;
  const needsStudent = method === "student" || method === "student_code";
  const found = await api<RosterClaimResult>(
    "/roster/claim",
    "POST",
    {
      invite_code: event.code,
      method,
      ...(needsStudent ? { student_id: studentId.trim() } : {}),
      ...(method === "student_code" ? { secret: secret.trim() } : {}),
      ...(method === "link" ? { secret: token } : {}),
    },
    AbortSignal.timeout(15000),
  );
  form.setReturning(
    found.admitted && found.event_id === returning?.eventId ? returning : undefined,
  );
  form.setNeedsForm(false);
  form.setResult(found);
  form.setPrefill(found.state === "claimed" ? found.prefill : null);
  if (found.state === "claimed") clearRosterLink(event.code);
}

function claimEntry(event: PublicEvent, form: ClaimForm) {
  return form.run(async () => {
    try {
      await verify(event, form);
    } catch (failure) {
      if (!(failure instanceof ApiFailure && failure.registrationRequired)) throw failure;
      form.setResult(null);
      form.setNeedsForm(true);
    }
  });
}

function MethodPicker({ form }: { form: ClaimForm }) {
  const { method, methods, setMethod, setResult, clearError } = form;
  if (methods.length < 2) return null;
  return (
    <select
      aria-label="核验方式"
      disabled={form.busy}
      value={method}
      onChange={(e) => {
        setResult(null);
        clearError();
        setMethod(e.target.value as RosterMethod);
      }}
    >
      {methods.map((item) => (
        <option key={item} value={item}>
          {METHOD_NAMES[item].replace("（要你逐个确认）", "")}
        </option>
      ))}
    </select>
  );
}

function MethodFields({ form }: { form: ClaimForm }) {
  const { method, studentId, setStudentId, secret, setSecret } = form;
  const needsStudent = method === "student" || method === "student_code";
  return (
    <>
      <MethodPicker form={form} />
      {(method === "phone" || method === "email") && (
        <p>用你登录时验证过的{method === "phone" ? "手机号" : "邮箱"}核对。</p>
      )}
      {needsStudent && (
        <input
          required
          placeholder="学号"
          aria-label="学号"
          autoComplete="off"
          maxLength={40}
          disabled={form.busy}
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
        />
      )}
      {method === "student_code" && (
        <input
          required
          placeholder="核验码"
          aria-label="核验码"
          autoComplete="off"
          maxLength={80}
          disabled={form.busy}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      )}
    </>
  );
}

function mismatchHint(method: RosterMethod) {
  if (method === "link") return "请重新打开主办方发给你的个人链接，或联系主办方。";
  if (method === "phone" || method === "email") {
    return `请核实登录时验证的${METHOD_NAMES[method]}是否与报名时一致，或联系主办方。`;
  }
  return "请检查学号和核验码，或联系主办方。";
}

function renderVerification(event: PublicEvent, form: ClaimForm) {
  const { result, busy } = form;
  return (
    <form
      className="act-add act-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void claimEntry(event, form);
      }}
    >
      <PropIcon name="card" className="en-verify-icon sky-float" />
      <p>
        {form.admits
          ? "名单核验通过后，答完本场必答题即可直接入场。"
          : "名单只用于填资料，不会自动报名或授予活动职责。"}
      </p>
      {form.method === "student" && <p>只填学号时，须由主办方人工核对。</p>}
      <MethodFields form={form} />
      {result?.state === "not_found" && (
        <p role="alert" className="ev-error">
          没有核对上。{mismatchHint(form.method)}
        </p>
      )}
      <button type="submit" className="ev-primary" disabled={busy}>
        {busy ? "核对中…" : "核验"}
      </button>
    </form>
  );
}

function claimStatus(event: PublicEvent, admitted: boolean) {
  if (admitted) return "已入场。";
  if (event.viewer?.state === "active") return "已核对。你已是本场成员。";
  if (event.viewer?.state === "pending") return "已核对。你的申请仍在等待审核。";
  if (event.viewer?.state === "waitlisted") return "已核对。你仍在候补，补上名额后才能入场。";
  if (event.join_policy === "roster") return "已核对，尚未入场。请联系主办方确认资格。";
  const available = acceptsRegistration(event);
  return "已核对，还没报名。" + (available ? "请继续报名。" : "报名暂未开放，请联系主办方。");
}

function AwaitingReview({ event, form }: ClaimProps) {
  return (
    <>
      <CloudState compact>
        申请已提交，等待主办方核对。
        {form.admits
          ? "通过后查看进度，如有必答题，请先补齐。"
          : "通过后请再打开这里确认资料，入场仍需另外报名。"}
      </CloudState>
      <button
        type="button"
        className="ev-primary"
        disabled={form.busy}
        onClick={() => void claimEntry(event, form)}
      >
        查看进度
      </button>
      {form.result?.reference && (
        <p>
          核对号 <b>{form.result.reference}</b>。仅供本人与主办方当面核对，不能当作入场凭据。
        </p>
      )}
    </>
  );
}

function RequiredQuestions({ event, form }: ClaimProps) {
  return (
    <>
      <p>身份已核验。请先完成报名题，再确认入场。</p>
      <EnrollmentStep
        code={event.code}
        eventId={form.eventId}
        title={event.info.title}
        mode="roster"
        label="确认入场"
        busy={form.busy}
        setBusy={form.setBusy}
        onContinue={(returning) => verify(event, form, returning)}
      />
    </>
  );
}
function ClaimSteps({ event, form }: { event: PublicEvent; form: ClaimForm }) {
  const { result, prefill, saved } = form;
  if (form.returning)
    return (
      <ReturnNeed
        member={form.returning}
        busy={form.busy}
        setBusy={form.setBusy}
        finish={() => form.setReturning(undefined)}
      />
    );
  if (form.needsForm) return <RequiredQuestions event={event} form={form} />;
  if (
    result?.state === "awaiting" ||
    (form.method === "student" && result?.state === "not_found")
  ) {
    return <AwaitingReview event={event} form={form} />;
  }
  if (!result || result.state === "not_found") return renderVerification(event, form);
  const status = claimStatus(event, result.admitted);
  if (saved || !prefill)
    return (
      <CloudState pose={result.admitted || saved ? "cheer" : "card"}>
        {status}
        {saved && "资料草稿已保存，只补空白项，不会自动公开。"}
      </CloudState>
    );
  return (
    <RosterPrefillForm
      status={status}
      prefill={prefill}
      change={form.setPrefill}
      busy={form.busy}
      eventId={result.event_id}
      run={form.run}
      saved={() => form.setSaved(true)}
    />
  );
}

type ClaimProps = { event: PublicEvent; form: ClaimForm };
function canContinue(event: PublicEvent, result: RosterClaimResult | null) {
  return (
    result?.state === "claimed" &&
    !result.admitted &&
    !waiting(event.viewer?.state) &&
    event.viewer?.state !== "active" &&
    acceptsRegistration(event)
  );
}

function CloseClaim({ event, form }: ClaimProps) {
  const { result, dialog, busy } = form;
  return (
    <div className="ev-dialog-row">
      <button
        type="button"
        className="ev-ghost"
        disabled={busy}
        onClick={() => dialog.current?.close()}
      >
        关闭
      </button>
      {result?.admitted && (
        <button
          type="button"
          className="ev-primary"
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          进入活动
        </button>
      )}
      {!busy && canContinue(event, result) && (
        <a className="ev-primary" href={"/e/" + encodeURIComponent(event.code) + "?join=1"}>
          {joinLabel(event, false, event.viewer?.state ?? null)}
        </a>
      )}
    </div>
  );
}
function ClaimDialog({ event, form }: ClaimProps) {
  const { dialog, error, busy, result } = form;
  return (
    <dialog
      ref={dialog}
      className={`ev-dialog en-dialog${form.needsForm || form.returning ? " en-admission" : ""}`}
      aria-labelledby="roster-title"
      style={event.settings?.artwork && skyStyle(event.settings.artwork)}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        if (result?.admitted) refreshInvitation(event.code);
        form.setNeedsForm(false);
        if (result && result.state !== "claimed") form.setResult(null);
      }}
    >
      <h3 id="roster-title">名单核验</h3>
      <ClaimSteps event={event} form={form} />
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {!form.returning && <CloseClaim event={event} form={form} />}
    </dialog>
  );
}

export function RosterClaim({ event }: { event: PublicEvent }) {
  const form = useClaimForm(event);
  if (event.status === "cancelled" || event.status === "draft") return null;
  if (event.viewer?.role === "organizer" || event.viewer?.state === "removed") return null;
  if (!form.methods.length) return <MissingMethod event={event} form={form} />;
  return (
    <>
      <button
        type="button"
        className={event.join_policy === "roster" ? "ev-primary" : "ev-ghost"}
        onClick={() => form.dialog.current?.showModal()}
      >
        {event.join_policy === "roster" ? joinOptions.roster.button : "核对名单"}
      </button>
      <ClaimDialog event={event} form={form} />
    </>
  );
}
