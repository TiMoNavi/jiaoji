import { useEffect, useState, type FormEvent } from "react";
import { InviteCode, type PublicEvent } from "@jiaoji/schema";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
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

const timeout = () => AbortSignal.timeout(15_000);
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
  if (!InviteCode.safeParse(text).success) {
    setInvite({ status: "bad", message: "邀请码是 6 到 8 位字母和数字" });
    return false;
  }
  setInvite({ status: "checking" });
  try {
    const event = await api<PublicEvent>(
      `/invites/${encodeURIComponent(text)}`,
      "GET",
      undefined,
      timeout(),
    );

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
          : "查不到活动，请重试，或清空邀请码后跳过",
    });
    return false;
  }
}

export async function readRegistration(signal: AbortSignal): Promise<Pending | "expired"> {
  try {
    const value = await api<Pending>(
      "/auth/registration",
      "GET",
      undefined,
      AbortSignal.any([signal, timeout()]),
    );
    if (
      !value?.policy_versions?.privacy ||
      !value.policy_versions.terms ||
      typeof value.return_to !== "string"
    )
      throw new Error("注册信息不完整，请重新读取");
    return { ...value, return_to: landingFor(value.return_to) };
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "unauthorized") return "expired";
    throw failure;
  }
}

function usePendingRegistration({ setPending, setRetryTarget }: Fields) {
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readRegistration(controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        if (value !== "expired") setRetryTarget(value.return_to);
        setPending(value);
      },
      (error) => {
        if (!controller.signal.aborted) setLoadError(errorText(error));
      },
    );
    return () => controller.abort();
  }, [setPending, setRetryTarget, attempt]);
  function retry() {
    setLoadError("");
    setAttempt((value) => value + 1);
  }
  return { loadError, retry };
}

async function register(current: Fields, pending: Pending) {
  const { setBusy, setError, setPending, setLeaving, setRetryTarget, name, code } = current;
  const target = landingFor(pending.return_to, code);
  setBusy(true);
  setRetryTarget(target);
  try {
    // 只创建账号。回到邀请页后，由本人确认报名或核验名单。
    await api(
      "/auth/register",
      "POST",
      {
        display_name: name.trim(),
        privacy_version: pending.policy_versions.privacy,
        terms_version: pending.policy_versions.terms,
      },
      timeout(),
    );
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
  const loading = usePendingRegistration(fields);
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
    ...loading,
    label,
    next: submitRegistration(fields),
  };
}

export type Registration = ReturnType<typeof useRegistration>;
