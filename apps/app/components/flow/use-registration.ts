import { useEffect, useState, type FormEvent } from "react";
import type { PublicEvent } from "@jiaoji/schema";
import { api, ApiFailure } from "@jiaoji/api-client";
import { landingFor } from "@jiaoji/web-kit/lib/session";

type Pending = {
  policy_versions: { terms: string; privacy: string; match: string };
  return_to: string;
};
type Invite =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "ok"; title: string; approval: boolean }
  | { status: "bad"; message: string };

const CODE = /^[2-9A-HJKMNP-Z]{6,8}$/;
export const LAST = 2;

function useRegistrationFields() {
  const [pending, setPending] = useState<Pending | null | "expired">(null);
  const [step, setStep] = useState(0);
  const [retryTarget, setRetryTarget] = useState("/events");
  const askCode = !!pending && pending !== "expired" && pending.return_to === "/events";
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<Invite>({ status: "idle" });
  const [agreed, setAgreed] = useState({ privacy: false, terms: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const ready = [!!name.trim(), invite.status !== "checking", agreed.privacy && agreed.terms][step];
  return {
    pending,
    setPending,
    retryTarget,
    setRetryTarget,
    askCode,
    step,
    setStep,
    name,
    setName,
    code,
    setCode,
    invite,
    setInvite,
    agreed,
    setAgreed,
    error,
    setError,
    busy,
    setBusy,
    leaving,
    setLeaving,
    ready,
  };
}

type Fields = ReturnType<typeof useRegistrationFields>;

async function checkInvite(value: string, setInvite: Fields["setInvite"]): Promise<boolean> {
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

function usePendingRegistration({ setPending, setRetryTarget }: Fields) {
  useEffect(() => {
    let live = true;
    api<Pending>("/auth/registration")
      .then((value) => {
        if (!live) return;
        const target = landingFor(value.return_to);
        setRetryTarget(target);
        setPending({ ...value, return_to: target });
      })
      .catch(() => {
        if (live) setPending("expired");
      });
    return () => {
      live = false;
    };
  }, [setPending, setRetryTarget]);
}

async function register(current: Fields, pending: Pending) {
  const { setBusy, setError, setPending, setLeaving, setRetryTarget, name, code } = current;
  const target = landingFor(pending.return_to, code);
  setBusy(true);
  setRetryTarget(target);
  try {
    // 只创建账号。回到邀请页后，由本人确认报名或核验名单。
    await api("/auth/register", "POST", {
      display_name: name.trim(),
      privacy_version: pending.policy_versions.privacy,
      terms_version: pending.policy_versions.terms,
    });
    setLeaving(target.startsWith("/e/") ? "注册好了，正在回到活动…" : "注册好了。");
    window.location.replace(target);
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "unauthorized") setPending("expired");
    else setError(failure instanceof Error ? failure.message : "没成功，请再试一次");
  } finally {
    setBusy(false);
  }
}

function submitRegistration(current: Fields) {
  return async function next(event?: FormEvent) {
    const { setError, step, setStep, code, setInvite, askCode, pending, busy, leaving, ready } =
      current;
    event?.preventDefault();
    if (!pending || pending === "expired" || !ready || busy || leaving) return;
    setError("");
    if (step === 1 && code.trim() && !(await checkInvite(code, setInvite))) return;
    if (step < LAST) return setStep(askCode ? step + 1 : LAST);
    await register(current, pending);
  };
}

export function useRegistration() {
  const fields = useRegistrationFields();
  usePendingRegistration(fields);
  const { step, code, busy } = fields;
  const label =
    step === 1 && !code.trim()
      ? "先跳过"
      : step === LAST
        ? busy
          ? "正在注册…"
          : "完成注册"
        : "下一步";
  return {
    ...fields,
    label,
    next: submitRegistration(fields),
  };
}

export type Registration = ReturnType<typeof useRegistration>;
