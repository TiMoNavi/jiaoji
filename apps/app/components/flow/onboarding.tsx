"use client";

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { IrisGradient } from "@jiaoji/web-kit/components/aui/iris-gradient";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import { LAYOUT } from "./onboarding/screens";
import { useOnboarding, type OnboardingState } from "./onboarding/state";
import { stepBody } from "./onboarding/steps";
import { nextStep } from "./onboarding/actions";

type Continue = ReturnType<typeof nextStep>;

function cloud({ leaving, key, step }: OnboardingState) {
  return (
    <motion.div
      className="tp-cloud-pilot"
      initial={{ left: "50%", top: "46%", width: 40, opacity: 0 }}
      animate={
        leaving
          ? { left: "50%", top: "50%", width: 190, opacity: 0, scale: 14 }
          : { ...LAYOUT[key].cloud, opacity: 1, scale: 1 }
      }
      transition={
        leaving
          ? { duration: 0.9, ease: [0.7, 0, 0.84, 0] }
          : { type: "spring", stiffness: 55, damping: 13, mass: 1 }
      }
    >
      {/* 换页时先放大再缩回，像穿过去 */}
      <motion.div
        key={step}
        initial={{ scale: step ? 1 : 0.6, rotate: 0 }}
        animate={{ scale: [null, 1.55, 1], rotate: [0, step % 2 ? 9 : -9, 0] }}
        transition={{ duration: 0.95, ease: "easeInOut" }}
      >
        <Cloud />
      </motion.div>
    </motion.div>
  );
}

function skipButton({ locked, needLogin, registering, setStep, flow, name }: OnboardingState) {
  return (
    <button
      type="button"
      className="tp-ghost"
      disabled={locked}
      onClick={() =>
        needLogin
          ? goLogin(`/start${window.location.search}`)
          : registering
            ? setStep(flow.indexOf(name.trim() ? "agree" : "name"))
            : setStep(flow.indexOf("contacts"))
      }
    >
      跳过
    </button>
  );
}

function header(current: OnboardingState) {
  const { step, lastStep } = current;
  return (
    <header className="tp-onboard-top">
      <a href="/" className="tp-logo">
        交集
      </a>
      <div
        className="tp-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={lastStep}
        aria-valuenow={step}
        aria-label="进场进度"
      >
        <motion.i
          initial={false}
          animate={{ width: `${(step / lastStep) * 100}%` }}
          transition={{ type: "spring", stiffness: 90, damping: 20 }}
        />
      </div>
      {/* 第一次来的人得先注册，“跳过”只跳过介绍、直接到最后确认 */}
      {skipButton(current)}
    </header>
  );
}

function questionSection(current: OnboardingState) {
  const { step, key, leaving, locked, notice } = current;
  return (
    <AnimatePresence mode="wait">
      <motion.section
        key={step}
        className="tp-step"
        data-step={LAYOUT[key].layout}
        initial={{ opacity: 0, filter: "blur(14px)", scale: 0.94 }}
        animate={{ opacity: leaving ? 0 : 1, filter: "blur(0px)", scale: 1 }}
        exit={{ opacity: 0, filter: "blur(14px)", scale: 1.07 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <div style={{ display: "contents" }} inert={locked}>
          {stepBody(current)}
        </div>
        {notice && (
          <p className="tp-register-error" role="status">
            {notice}
          </p>
        )}
      </motion.section>
    </AnimatePresence>
  );
}

function footer({
  step,
  locked,
  setStep,
  finished,
  ready,
  leaving,
  finishing,
  label,
}: OnboardingState) {
  return (
    <footer className="tp-onboard-foot">
      {step > 0 && (
        <button
          type="button"
          className="tp-ghost"
          disabled={locked}
          onClick={() => setStep(step - 1)}
        >
          上一步
        </button>
      )}
      <button
        type="submit"
        className="tp-primary"
        disabled={(!finished && (!ready || locked)) || leaving}
      >
        {finished ? "继续去和 AI 聊聊" : finishing || label}
      </button>
    </footer>
  );
}

function contactOptions({ setAskNoContact, setNoContactOk }: OnboardingState, next: Continue) {
  return (
    <div className="tp-confirm-actions">
      <button type="button" className="tp-primary" autoFocus onClick={() => setAskNoContact(false)}>
        去填一个
      </button>
      <button
        type="button"
        className="tp-ghost"
        onClick={() => {
          setAskNoContact(false);
          setNoContactOk(true);
          void next(undefined, true);
        }}
      >
        确定不留
      </button>
    </div>
  );
}

function contactConfirmation(current: OnboardingState, next: Continue) {
  return (
    <div className="tp-confirm-mask" role="presentation">
      <div
        className="tp-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="tp-nocontact-title"
        aria-describedby="tp-nocontact-body"
      >
        <h2 id="tp-nocontact-title">确定不留联系方式吗？</h2>
        <p id="tp-nocontact-body">
          没有联系方式，别人在现场认出你、想认识你的时候，没法联系到你。建议至少留一个微信号，只有同场的人看得到，之后随时可以改。
        </p>
        {contactOptions(current, next)}
      </div>
    </div>
  );
}

export function Onboarding() {
  const current = useOnboarding();
  const next = nextStep(current);
  return (
    <MotionConfig reducedMotion="user">
      <main className="tp-onboard">
        <IrisGradient
          className="tp-backdrop"
          colors={["#ffffff", "#f1e8ff", "#b392ff", "#7fd4ff", "#d6f75c"]}
          intensity={0.62}
          speed={18}
        />
        {cloud(current)}
        {header(current)}
        <form className="tp-onboard-body" onSubmit={next}>
          {questionSection(current)}
          {footer(current)}
        </form>
        {current.askNoContact && contactConfirmation(current, next)}
      </main>
    </MotionConfig>
  );
}
