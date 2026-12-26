import { useEffect, useState, type FormEvent } from "react";
import type { PublicEvent } from "@jiaoji/schema";
import { api, ApiFailure } from "@jiaoji/api-client";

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
export const LAST = 2;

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

function useRegistrationFields() {
  const [pending, setPending] = useState<Pending | null | "expired">(null);
  const [step, setStep] = useState(0);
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

function usePendingRegistration({ setPending, setCode, setInvite }: Fields) {
  useEffect(() => {
    api<Pending>("/auth/registration")
      .then((value) => {
        const start = participantStart(value.return_to);
        if (start) return window.location.replace(start);
        setPending(value);
        const prefilled = codeFrom(value.return_to);
        if (prefilled) {
          setCode(prefilled);
          void checkInvite(prefilled, setInvite);
        }
      })
      .catch(() => setPending("expired"));
  }, []);
}

function leaveRegistration(
  { invite, setLeaving, code }: Fields,
  pending: Pending,
  done: Registered,
) {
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
  window.setTimeout(() => window.location.assign(nextPage(pending.return_to, joinedCode)), 1400);
}

function submitRegistration(current: Fields) {
  return async function next(event?: FormEvent) {
    const { setError, step, code, setInvite, setStep, pending, setBusy, name, setPending } =
      current;
    event?.preventDefault();
    setError("");
    if (step === 1 && code.trim() && !(await checkInvite(code, setInvite))) return;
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
      leaveRegistration(current, pending, done);
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.code === "unauthorized") setPending("expired");
      else setError(failure instanceof Error ? failure.message : "没成功，请再试一次");
    } finally {
      setBusy(false);
    }
  };
}

export function useRegistration() {
  const fields = useRegistrationFields();
  usePendingRegistration(fields);
  const { step, code, busy, setInvite } = fields;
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
    check: (value: string) => checkInvite(value, setInvite),
    next: submitRegistration(fields),
  };
}

export type Registration = ReturnType<typeof useRegistration>;
