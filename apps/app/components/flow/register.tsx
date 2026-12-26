"use client";

/**
 * 首次登录后的注册补全（任务 11 的 /api/auth/register）。版式与进场页一致：一屏一问。
 * 参与者（从首页、活动页、进场页来的）不走这里：转去 /start，注册并进进场流程，只问一遍称呼。
 * 这里只留给主办方这类直接去办活动、管活动的人：称呼、邀请码（选填）、协议。
 */
import type { ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { IrisGradient } from "@jiaoji/web-kit/components/aui/iris-gradient";
import { TextReveal } from "@jiaoji/web-kit/components/aui/text-reveal";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { LAST, useRegistration, type Registration } from "./use-registration";
import { agreementFields } from "./registration-consent";

function expiredNotice() {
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

function nameQuestion({ name, setName }: Registration) {
  return (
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
}

function inviteNotice({ invite }: Registration) {
  return (
    <p id="invite-status" className="tp-register-invite" data-state={invite.status} role="status">
      {invite.status === "checking"
        ? "正在查找活动…"
        : invite.status === "ok"
          ? `「${invite.title}」${invite.approval ? "，需要主办方通过" : ""}`
          : invite.status === "bad"
            ? invite.message
            : " "}
    </p>
  );
}

function codeQuestion(current: Registration) {
  const { code, setCode, setInvite, check } = current;
  return (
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
        {inviteNotice(current)}
      </div>
    </Question>
  );
}

function agreementQuestion(current: Registration) {
  return (
    <Question
      title="最后确认一下"
      hint="看过再勾选。你的联系方式只在你同意后给对方看，不会出现在推荐里"
    >
      {agreementFields(current)}
    </Question>
  );
}

function registrationQuestion(current: Registration) {
  const { step, leaving, error } = current;
  const body =
    step === 0
      ? nameQuestion(current)
      : step === 1
        ? codeQuestion(current)
        : step === 2
          ? agreementQuestion(current)
          : null;
  return (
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
  );
}

function registrationFooter({ step, setStep, ready, busy, pending, label }: Registration) {
  return (
    <footer className="tp-onboard-foot">
      {step > 0 && (
        <button type="button" className="tp-ghost" onClick={() => setStep(step - 1)}>
          上一步
        </button>
      )}
      <button type="submit" className="tp-primary" disabled={!ready || busy || pending === null}>
        {label}
      </button>
    </footer>
  );
}

export function Register() {
  const current = useRegistration();
  const { step, pending, next, leaving } = current;
  if (pending === "expired") return expiredNotice();
  return (
    <Frame progress={step / LAST}>
      <form className="tp-onboard-body" onSubmit={next}>
        {registrationQuestion(current)}
        {!leaving && registrationFooter(current)}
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
