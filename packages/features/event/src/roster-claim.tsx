"use client";

/** 参与者认领名单上的自己：核验 → 看一眼带出的资料 → 本人确认。 */
import type { PublicEvent, RosterClaimResult, RosterMethod, RosterPrefill } from "@jiaoji/schema";
import { useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { METHOD_NAMES } from "./roster-data";
import { clearRosterLink, refreshInvitation, startFromInvite } from "./invite-route";
import { useRosterLookup } from "./roster-lookup";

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
  return { busy, error, run, clearError: () => setError("") };
}

function useClaimForm(event: PublicEvent) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lookup = useRosterLookup(event, dialog);
  const [studentId, setStudentId] = useState("");
  const [secret, setSecret] = useState("");
  const [result, setResult] = useState<RosterClaimResult | null>(null);
  const [prefill, setPrefill] = useState<RosterPrefill | null>(null);
  const [saved, setSaved] = useState(false);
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
  };
}

type ClaimForm = ReturnType<typeof useClaimForm>;

function claimEntry(event: PublicEvent, form: ClaimForm) {
  const { method, run, studentId, secret, token, setResult, setPrefill } = form;
  const needsStudent = method === "student" || method === "student_code";
  return run(async () => {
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
    setResult(found);
    setPrefill(found.state === "claimed" ? found.prefill : null);
    if (found.state === "claimed") clearRosterLink(event.code);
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
          disabled={form.busy}
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
        />
      )}
      {method === "student_code" && (
        <input
          required
          placeholder="核验码"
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
      <p>
        {form.admits
          ? "名单核验通过后直接入场。"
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
  if (event.viewer?.state === "pending") return "已核对。你的申请仍在等待审批。";
  if (event.join_policy === "roster") return "已核对，尚未入场。请联系主办方确认资格。";
  const available = !event.full && event.registration === "open";
  return (
    "已核对，还没报名。" + (available ? "关闭后请点“立即报名”。" : "报名暂未开放，请联系主办方。")
  );
}

function renderPrefill(form: ClaimForm, prefill: RosterPrefill, status: string) {
  const { run, result, setSaved, busy, setPrefill } = form;
  const confirm = (value: RosterPrefill) =>
    run(async () => {
      await api(
        `/events/${result!.event_id}/roster/mine`,
        "PUT",
        value,
        AbortSignal.timeout(15000),
      );
      setSaved(true);
    });

  const text = (label: string, key: "name" | "role" | "material", value: RosterPrefill) => (
    <label>
      {label}
      <input value={value[key]} onChange={(e) => setPrefill({ ...value, [key]: e.target.value })} />
    </label>
  );
  return (
    <form
      className="act-add act-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void confirm(prefill);
      }}
    >
      <p>{status}请核对名单里的资料，确认后只补空白项，不会自动公开。</p>
      {text("姓名", "name", prefill)}
      {text("身份", "role", prefill)}
      {text("简介", "material", prefill)}
      <button type="submit" className="ev-primary" disabled={busy}>
        保存为草稿
      </button>
    </form>
  );
}

function AwaitingReview({ form }: { form: ClaimForm }) {
  return (
    <>
      <p>
        申请已提交，等待主办方核对。
        {form.admits
          ? "通过后请刷新查看入场状态。"
          : "通过后请再打开这里确认资料，入场仍需另外报名。"}
      </p>
      {form.result?.reference && (
        <p>
          核对号 <b>{form.result.reference}</b>。仅供本人与主办方当面核对，不能当作入场凭据。
        </p>
      )}
    </>
  );
}

function ClaimSteps({ event, form }: { event: PublicEvent; form: ClaimForm }) {
  const { result, prefill, saved } = form;
  if (
    result?.state === "awaiting" ||
    (form.method === "student" && result?.state === "not_found")
  ) {
    return <AwaitingReview form={form} />;
  }
  if (!result || result.state === "not_found") return renderVerification(event, form);
  const status = claimStatus(event, result.admitted);
  if (saved || !prefill)
    return (
      <p>
        {status}
        {saved && "资料草稿已保存，只补空白项，不会自动公开。"}
      </p>
    );
  return renderPrefill(form, prefill, status);
}

type ClaimProps = { event: PublicEvent; form: ClaimForm };
function ClaimDialog({ event, form }: ClaimProps) {
  const { dialog, error, busy, result } = form;
  return (
    <dialog
      ref={dialog}
      className="ev-dialog"
      aria-labelledby="roster-title"
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        if (result?.admitted) refreshInvitation(event.code);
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
      <div className="ev-dialog-row">
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          关闭
        </button>
      </div>
    </dialog>
  );
}

function MissingMethod({ event, form }: ClaimProps) {
  if (form.failure) {
    return (
      <div>
        <p role="alert" className="ev-error">
          {form.failure}
        </p>
        <button type="button" className="ev-ghost" onClick={form.retry}>
          重试名单核验
        </button>
      </div>
    );
  }
  if (
    !event.viewer &&
    event.join_policy !== "roster" &&
    (form.token || event.full || event.registration !== "open")
  ) {
    return (
      <button type="button" className="ev-ghost" onClick={() => startFromInvite(event.code)}>
        名单核验
      </button>
    );
  }
  if (!form.loaded || event.join_policy !== "roster" || event.viewer?.state === "active")
    return null;
  return (
    <p role="status">
      {form.personalLinkOnly
        ? "请使用主办方发给你的个人链接。"
        : "暂无可用核验方式，请联系主办方。"}
    </p>
  );
}

export function RosterClaim({ event }: { event: PublicEvent }) {
  const form = useClaimForm(event);
  if (event.viewer?.role === "organizer" || event.viewer?.state === "removed") return null;
  if (!form.methods.length) return <MissingMethod event={event} form={form} />;
  return (
    <>
      <button
        type="button"
        className={event.join_policy === "roster" ? "ev-primary" : "ev-ghost"}
        onClick={() => form.dialog.current?.showModal()}
      >
        名单核验
      </button>
      <ClaimDialog event={event} form={form} />
    </>
  );
}
