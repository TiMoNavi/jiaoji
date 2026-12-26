"use client";

/**
 * 首次登录后的注册补全（任务 11 的 /api/auth/register）。版式与进场页一致：一屏一问。
 * 参与者（从首页、活动页、进场页来的）不走这里：转去 /start，注册并进进场流程，只问一遍称呼。
 * 这里只留给主办方这类直接去办活动、管活动的人：称呼、邀请码（选填）、协议。
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import type { PublicEvent } from "@jiaoji/schema";
import { IrisGradient } from "@jiaoji/web-kit/components/aui/iris-gradient";
import { TextReveal } from "@jiaoji/web-kit/components/aui/text-reveal";
import { api, ApiFailure } from "@jiaoji/api-client";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";

type Pending = {
  policy_versions: { terms: string; privacy: string; match: string };
  return_to: string;
};
type Registered = {
  display_name: string;
  invite?: { state: string } | { error: { message: string } };
};
type Invite =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "ok"; title: string; approval: boolean }
  | { status: "bad"; message: string };

const CODE = /^[2-9A-HJKMNP-Z]{6,8}$/;
const LAST = 2;

/** return_to 里带的邀请码：/start?code=XXXX 或 /e/XXXX */
function codeFrom(returnTo: string) {
  try {
    const url = new URL(returnTo, "http://local");
    const fromPath = url.pathname.match(/^\/e\/([^/]+)/)?.[1];
    return (url.searchParams.get("code") ?? fromPath ?? "").toUpperCase();
  } catch {
    return "";
  }
}

/** 回到这些页面的是参与者，注册并进进场流程 */
function participantStart(returnTo: string) {
  const path = (returnTo || "/").split(/[?#]/)[0] ?? "/";
  if (!/^\/($|go|start|chat|find|p\/|e\/)/.test(path)) return null;
  const code = codeFrom(returnTo);
  return code ? `/start?code=${encodeURIComponent(code)}` : "/start";
}

/**
 * 注册完成后去哪。首页没意义，换成进场；从活动页报名进来、并且已经凭邀请码入场（或提交了申请）的，
 * 直接去进场页做画像，不用回活动页再点一次报名。
 */
function nextPage(returnTo: string, joinedCode: string | null) {
  if (joinedCode && /^\/e\//.test(returnTo)) return `/start?code=${encodeURIComponent(joinedCode)}`;
  return !returnTo || returnTo === "/" || returnTo === "/go" ? "/start" : returnTo;
}

export function Register() {
  const [pending, setPending] = useState<Pending | null | "expired">(null);
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<Invite>({ status: "idle" });
  const [agreed, setAgreed] = useState({ privacy: false, terms: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);

  useEffect(() => {
    api<Pending>("/auth/registration")
      .then((value) => {
        const start = participantStart(value.return_to);
        if (start) return window.location.replace(start);
        setPending(value);
        const prefilled = codeFrom(value.return_to);
        if (prefilled) {
          setCode(prefilled);
          void check(prefilled);
        }
      })
      .catch(() => setPending("expired"));
  }, []);

  async function check(value: string): Promise<boolean> {
    const text = value.trim().toUpperCase();
    if (!text) {
      setInvite({ status: "idle" });
      return true;
    }
    if (!CODE.test(text)) {
      setInvite({ status: "bad", message: "邀请码是 6 到 8 位字母和数字" });
      return false;
    }
    setInvite({ status: "checking" });
    try {
      const event = await api<PublicEvent>(`/invites/${encodeURIComponent(text)}`);
      if (event.full) {
        setInvite({ status: "bad", message: `「${event.info.title}」名额已满` });
        return false;
      }
      setInvite({
        status: "ok",
        title: event.info.title,
        approval: event.join_policy === "approval",
      });
      return true;
    } catch (failure) {
      setInvite({
        status: "bad",
        message:
          failure instanceof ApiFailure && failure.code === "not_found"
            ? "没有找到这个邀请码，看看有没有输错"
            : "暂时查不了邀请码，可以先跳过，之后在活动页加入",
      });
      return false;
    }
  }

  const ready = [!!name.trim(), invite.status !== "checking", agreed.privacy && agreed.terms][step];

  async function next(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    if (step === 1 && code.trim() && !(await check(code))) return;
    if (step < LAST) {
      setStep(step + 1);
      return;
    }
    if (pending === null || pending === "expired") return;
    setBusy(true);
    try {
      const done = await api<Registered>("/auth/register", "POST", {
        display_name: name.trim(),
        privacy_version: pending.policy_versions.privacy,
        terms_version: pending.policy_versions.terms,
        ...(code.trim() ? { invite_code: code.trim().toUpperCase() } : {}),
      });
      const joined = done.invite && "state" in done.invite ? done.invite.state : null;
      setLeaving(
        done.invite && "error" in done.invite
          ? `注册好了。不过没能加入活动：${done.invite.error.message}`
          : joined === "pending"
            ? "注册好了，已经提交入场申请，主办方通过后就能看到全场。"
            : joined
              ? `注册好了，已经加入「${invite.status === "ok" ? invite.title : "活动"}」。`
              : "注册好了。",
      );
      const joinedCode = joined ? code.trim().toUpperCase() : null;
      window.setTimeout(
        () => window.location.assign(nextPage(pending.return_to, joinedCode)),
        1400,
      );
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.code === "unauthorized") setPending("expired");
      else setError(failure instanceof Error ? failure.message : "没成功，请再试一次");
    } finally {
      setBusy(false);
    }
  }

  if (pending === "expired") {
    return (
      <Frame>
        <section className="tp-step tp-register-note">
          <TextReveal as="h1" by="char" stagger={35} text="登录已经过期了" className="tp-title" />
          <p className="tp-sub">重新登录一下，就能接着注册。</p>
          <button type="button" className="tp-primary" onClick={() => goLogin("/start")}>
            重新登录
          </button>
        </section>
      </Frame>
    );
  }

  let body: ReactNode = null;
  if (step === 0)
    body = (
      <Question title="大家怎么称呼你？" hint="会显示在你的画像上，之后也能改">
        <input
          className="tp-line-input tp-line-input-xl"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="名字或昵称"
          maxLength={16}
          aria-label="名字或昵称"
          autoComplete="nickname"
          autoFocus
        />
      </Question>
    );
  if (step === 1)
    body = (
      <Question title="有活动邀请码吗？" hint="主办方给的 6 位码，海报和二维码上都有。没有也能先用">
        <div className="tp-register-code">
          <input
            className="tp-line-input tp-line-input-xl"
            value={code}
            onChange={(e) => {
              setCode(
                e.target.value
                  .toUpperCase()
                  .replace(/[^0-9A-Z]/g, "")
                  .slice(0, 8),
              );
              setInvite({ status: "idle" });
            }}
            onBlur={() => void check(code)}
            placeholder="选填"
            autoCapitalize="characters"
            aria-label="活动邀请码"
            aria-describedby="invite-status"
            autoFocus
          />
          <p
            id="invite-status"
            className="tp-register-invite"
            data-state={invite.status}
            role="status"
          >
            {invite.status === "checking"
              ? "正在查找活动…"
              : invite.status === "ok"
                ? `「${invite.title}」${invite.approval ? "，需要主办方通过" : ""}`
                : invite.status === "bad"
                  ? invite.message
                  : " "}
          </p>
        </div>
      </Question>
    );
  if (step === 2)
    body = (
      <Question
        title="最后确认一下"
        hint="看过再勾选。你的联系方式只在你同意后给对方看，不会出现在推荐里"
      >
        <div className="tp-register-agree">
          <label>
            <input
              type="checkbox"
              checked={agreed.privacy}
              onChange={(e) => setAgreed({ ...agreed, privacy: e.target.checked })}
            />
            <span>
              我已阅读并同意{" "}
              <a href="/privacy" target="_blank">
                隐私政策
              </a>
            </span>
          </label>
          <label>
            <input
              type="checkbox"
              checked={agreed.terms}
              onChange={(e) => setAgreed({ ...agreed, terms: e.target.checked })}
            />
            <span>
              我已阅读并同意{" "}
              <a href="/terms" target="_blank">
                服务条款
              </a>
            </span>
          </label>
        </div>
      </Question>
    );

  const label =
    step === 1 && !code.trim()
      ? "先跳过"
      : step === LAST
        ? busy
          ? "正在注册…"
          : "完成注册"
        : "下一步";

  return (
    <Frame progress={step / LAST}>
      <form className="tp-onboard-body" onSubmit={next}>
        <AnimatePresence mode="wait">
          <motion.section
            key={leaving ? "done" : step}
            className="tp-step"
            data-step="4"
            initial={{ opacity: 0, filter: "blur(14px)", scale: 0.94 }}
            animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }}
            exit={{ opacity: 0, filter: "blur(14px)", scale: 1.07 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            {leaving ? (
              <TextReveal as="h1" by="char" stagger={30} text={leaving} className="tp-title" />
            ) : (
              body
            )}
            {error && !leaving && (
              <p className="tp-register-error" role="alert">
                {error}
              </p>
            )}
          </motion.section>
        </AnimatePresence>

        {!leaving && (
          <footer className="tp-onboard-foot">
            {step > 0 && (
              <button type="button" className="tp-ghost" onClick={() => setStep(step - 1)}>
                上一步
              </button>
            )}
            <button
              type="submit"
              className="tp-primary"
              disabled={!ready || busy || pending === null}
            >
              {label}
            </button>
          </footer>
        )}
      </form>
    </Frame>
  );
}

function Frame({ progress = 0, children }: { progress?: number; children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <main className="tp-onboard">
        <IrisGradient
          className="tp-backdrop"
          colors={["#ffffff", "#f1e8ff", "#b392ff", "#7fd4ff", "#d6f75c"]}
          intensity={0.62}
          speed={18}
        />
        <div className="tp-register-cloud" aria-hidden>
          <Cloud />
        </div>
        <header className="tp-onboard-top">
          <a href="/" className="tp-logo">
            交集
          </a>
          <div
            className="tp-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label="注册进度"
          >
            <motion.i
              initial={false}
              animate={{ width: `${progress * 100}%` }}
              transition={{ type: "spring", stiffness: 90, damping: 20 }}
            />
          </div>
          <span />
        </header>
        {children}
      </main>
    </MotionConfig>
  );
}

function Question({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <>
      <TextReveal as="h1" by="char" stagger={35} text={title} className="tp-title" />
      <p className="tp-sub">{hint}</p>
      <div className="tp-answer">{children}</div>
    </>
  );
}
