"use client";

/** 参与者认领名单上的自己：核验 → 看一眼带出的资料 → 本人确认。 */
import type { PublicEvent, RosterClaimResult, RosterMethod, RosterPrefill } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { METHOD_NAMES } from "./roster-manage";

const storageKey = (code: string) => `jiaoji-roster-link:${code}`;

function useClaimRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(work: () => Promise<unknown>) {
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
  return { busy, error, run };
}

function useClaimForm() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [methods, setMethods] = useState<RosterMethod[]>([]);
  const [method, setMethod] = useState<RosterMethod>("phone");
  const [token, setToken] = useState("");
  const [studentId, setStudentId] = useState("");
  const [secret, setSecret] = useState("");
  const [result, setResult] = useState<RosterClaimResult | null>(null);
  const [prefill, setPrefill] = useState<RosterPrefill | null>(null);
  const [saved, setSaved] = useState(false);
  const request = useClaimRequest();
  return {
    dialog,
    methods,
    setMethods,
    method,
    setMethod,
    token,
    setToken,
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

function useClaimMethods(event: PublicEvent, form: ClaimForm) {
  const { dialog, setToken, setMethods, setMethod } = form;
  const signedIn = Boolean(event.viewer);

  useEffect(() => {
    // 个人链接里的令牌先收起来，登录跳转回来还在；地址栏里不留
    const url = new URL(window.location.href);
    const fromLink = url.searchParams.get("roster");
    if (fromLink) {
      sessionStorage.setItem(storageKey(event.code), fromLink);
      url.searchParams.delete("roster");
      window.history.replaceState(null, "", url);
    }
    const stored = sessionStorage.getItem(storageKey(event.code)) ?? "";
    setToken(stored);
    if (!signedIn) return;
    api<{ methods: RosterMethod[] }>(`/roster/lookup?code=${encodeURIComponent(event.code)}`).then(
      (found) => {
        const usable = found.methods.filter((item) => item !== "link" || stored);
        setMethods(usable);
        if (usable.length) setMethod(stored && usable.includes("link") ? "link" : usable[0]!);
        if (stored && usable.includes("link")) dialog.current?.showModal();
      },
      // 名单服务没开就当没有名单
      () => setMethods([]),
    );
  }, [event.code, signedIn]);
}

function claimEntry(event: PublicEvent, form: ClaimForm) {
  const { method, run, studentId, secret, token, setResult, setPrefill } = form;
  const needsStudent = method === "student" || method === "student_code";
  return run(async () => {
    const found = await api<RosterClaimResult>("/roster/claim", "POST", {
      invite_code: event.code,
      method,
      ...(needsStudent ? { student_id: studentId.trim() } : {}),
      ...(method === "student_code" ? { secret: secret.trim() } : {}),
      ...(method === "link" ? { secret: token } : {}),
    });
    setResult(found);
    setPrefill(found.prefill);
    if (found.state === "claimed") sessionStorage.removeItem(storageKey(event.code));
  });
}

function MethodFields({ form }: { form: ClaimForm }) {
  const { method, methods, setMethod, studentId, setStudentId, secret, setSecret } = form;
  const needsStudent = method === "student" || method === "student_code";
  return (
    <>
      {methods.length > 1 && (
        <select value={method} onChange={(e) => setMethod(e.target.value as RosterMethod)}>
          {methods.map((item) => (
            <option key={item} value={item}>
              {METHOD_NAMES[item].replace("（要你逐个确认）", "")}
            </option>
          ))}
        </select>
      )}
      {(method === "phone" || method === "email") && (
        <p>用你登录时验证过的{method === "phone" ? "手机号" : "邮箱"}核对。</p>
      )}
      {needsStudent && (
        <input
          required
          placeholder="学号"
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
        />
      )}
      {method === "student_code" && (
        <input
          required
          placeholder="核验码"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      )}
    </>
  );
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
      <p>主办方的名单上有你的话，核验后直接入场。</p>
      <MethodFields form={form} />
      {result?.state === "not_found" && (
        <p className="ev-error">没有核对上。检查一下填的内容，或者问主办方。</p>
      )}
      <button type="submit" className="ev-primary" disabled={busy}>
        {busy ? "核对中…" : "核验"}
      </button>
    </form>
  );
}

function renderPrefill(form: ClaimForm, prefill: RosterPrefill) {
  const { run, result, setSaved, busy, setPrefill } = form;
  const confirm = (value: RosterPrefill) =>
    run(async () => {
      await api(`/events/${result!.event_id}/roster/mine`, "PUT", value);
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
      <p>已入场。这是名单里带来的资料，改好再保存；只会补你还没填的部分。</p>
      {text("姓名", "name", prefill)}
      {text("身份", "role", prefill)}
      {text("简介", "material", prefill)}
      <button type="submit" className="ev-primary" disabled={busy}>
        保存为草稿
      </button>
    </form>
  );
}

function ClaimSteps({ event, form }: { event: PublicEvent; form: ClaimForm }) {
  const { result, prefill, saved } = form;
  if (!result || result.state === "not_found") return renderVerification(event, form);
  if (result.state === "awaiting") return <p>已经提交。主办方确认后，你会出现在这场活动里。</p>;
  if (saved || !prefill) return <p>已入场。资料里空着的部分已经按名单补上，发布画像前都可以改。</p>;
  return renderPrefill(form, prefill);
}

export function RosterClaim({ event }: { event: PublicEvent }) {
  const form = useClaimForm();
  useClaimMethods(event, form);
  const { methods, dialog, error, result } = form;
  if (!methods.length || event.viewer?.role === "organizer") return null;
  return (
    <>
      <button type="button" className="ev-ghost" onClick={() => dialog.current?.showModal()}>
        名单核验
      </button>
      <dialog ref={dialog} className="ev-dialog" aria-labelledby="roster-title">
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
            onClick={() => {
              dialog.current?.close();
              // 入场后页面上的报名状态要跟着变
              if (result?.state === "claimed") window.location.reload();
            }}
          >
            关闭
          </button>
        </div>
      </dialog>
    </>
  );
}
