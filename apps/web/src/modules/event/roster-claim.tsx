"use client";

/** 参与者认领名单上的自己：核验 → 看一眼带出的资料 → 本人确认。 */
import type { PublicEvent, RosterClaimResult, RosterMethod, RosterPrefill } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import { METHOD_NAMES } from "./roster-manage";

const storageKey = (code: string) => `jiaoji-roster-link:${code}`;

export function RosterClaim({ event }: { event: PublicEvent }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [methods, setMethods] = useState<RosterMethod[]>([]);
  const [admits, setAdmits] = useState(true);
  const [method, setMethod] = useState<RosterMethod>("phone");
  const [token, setToken] = useState("");
  const [studentId, setStudentId] = useState("");
  const [secret, setSecret] = useState("");
  const [result, setResult] = useState<RosterClaimResult | null>(null);
  const [prefill, setPrefill] = useState<RosterPrefill | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
    api<{ methods: RosterMethod[]; admits: boolean }>(
      `/roster/lookup?code=${encodeURIComponent(event.code)}`,
    ).then(
      (found) => {
        const usable = found.methods.filter((item) => item !== "link" || stored);
        setMethods(usable);
        setAdmits(found.admits);
        if (usable.length) setMethod(stored && usable.includes("link") ? "link" : usable[0]!);
        if (stored && usable.includes("link")) dialog.current?.showModal();
      },
      // 名单服务没开就当没有名单
      () => setMethods([]),
    );
  }, [event.code, signedIn]);

  if (!methods.length || event.viewer?.role === "organizer") return null;
  const needsStudent = method === "student" || method === "student_code";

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

  const claim = () =>
    run(async () => {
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
    <>
      <button type="button" className="ev-ghost" onClick={() => dialog.current?.showModal()}>
        名单核验
      </button>
      <dialog ref={dialog} className="ev-dialog" aria-labelledby="roster-title">
        <h3 id="roster-title">名单核验</h3>
        {!result || result.state === "not_found" ? (
          <form
            className="act-add act-stack"
            onSubmit={(e) => {
              e.preventDefault();
              void claim();
            }}
          >
            <p>
              {admits
                ? "主办方的名单上有你的话，核验后直接入场。"
                : "主办方的名单上有你的话，核验后帮你填好资料。报名还要另外点“立即报名”。"}
            </p>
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
            {result?.state === "not_found" && (
              <p className="ev-error">没有核对上。检查一下填的内容，或者问主办方。</p>
            )}
            <button type="submit" className="ev-primary" disabled={busy}>
              {busy ? "核对中…" : "核验"}
            </button>
          </form>
        ) : result.state === "awaiting" ? (
          <p>
            {admits
              ? "已经提交。主办方确认后，你会出现在这场活动里。"
              : "已经提交。主办方确认后，再打开这里看名单带来的资料。"}
          </p>
        ) : saved || !prefill ? (
          <p>
            {result.admitted ? "已入场。" : "已核对。"}
            资料里空着的部分已经按名单补上，发布画像前都可以改。
          </p>
        ) : (
          <form
            className="act-add act-stack"
            onSubmit={(e) => {
              e.preventDefault();
              void confirm(prefill);
            }}
          >
            <p>
              {result.admitted ? "已入场。" : "已核对，还没报名。"}
              这是名单里带来的资料，改好再保存；只会补你还没填的部分。
            </p>
            {text("姓名", "name", prefill)}
            {text("身份", "role", prefill)}
            {text("简介", "material", prefill)}
            <button type="submit" className="ev-primary" disabled={busy}>
              保存为草稿
            </button>
          </form>
        )}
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
              if (result?.admitted) window.location.reload();
            }}
          >
            关闭
          </button>
        </div>
      </dialog>
    </>
  );
}
