import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import { clearDraft, saveDraft, saveRetry } from "./registration/draft";
import {
  checkInvite,
  createAccount,
  finishContact,
  loadRegistration,
  type RegistrationData,
} from "./registration/network";
import {
  canContinue,
  contactProblem,
  destination,
  initialForm,
  type Form,
  type Invite,
  type Recovery,
} from "./registration/steps";

export { readRegistration } from "./registration/network";

const unchecked = { terms: false, privacy: false };

function useRegistrationSource() {
  const [source, setSource] = useState<RegistrationData | "expired" | null>(null);
  const [loadError, setFailure] = useState("");
  const [attempt, restart] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadRegistration(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setSource(value);
      },
      (failure) => {
        if (!controller.signal.aborted) setFailure(errorText(failure));
      },
    );
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  const retry = () => {
    setFailure("");
    setSource(null);
    restart((previous) => previous + 1);
  };
  return { source, setSource, loadError, retry };
}

function useInvite(code: string) {
  const [checked, remember] = useState<{ code: string; invite: Invite }>();
  const [attempt, increment] = useState(0);
  useEffect(() => {
    if (!code) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const invite = await checkInvite(code, controller.signal);
      if (!controller.signal.aborted) remember({ code, invite });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [code, attempt]);
  const invite: Invite = !code
    ? { status: "idle" }
    : checked?.code === code
      ? checked.invite
      : { status: "checking" };
  const retryInvite = () => {
    remember(undefined);
    increment((previous) => previous + 1);
  };
  return { invite, retryInvite, clearInvite: () => remember(undefined) };
}

type Source = ReturnType<typeof useRegistrationSource>;

function useAnswers({ source, setSource }: Source) {
  const [agreed, setAgreed] = useState(unchecked);
  const [error, setError] = useState("");
  const data = source && source !== "expired" ? source : null;
  const form = data?.form ?? initialForm();
  const recovery = !!data?.recovery;
  const askCode = data?.pending?.return_to === "/events";
  const invitation = useInvite(askCode && form.step === 2 ? form.code : "");
  const inviteReady = ["idle", "ok"].includes(invitation.invite.status);
  const ready =
    !!data && (recovery ? !contactProblem(form) : canContinue(form, agreed) && inviteReady);

  function change(next: Form) {
    if (!data) return;
    setError("");
    if (form.step !== next.step) setAgreed(unchecked);
    if (form.code !== next.code || form.step !== next.step) invitation.clearInvite();
    if (data.recovery) saveRetry(data.recovery, next);
    else saveDraft(data.pending, next);
    setSource({ ...data, form: next });
  }

  return {
    data,
    form,
    change,
    agreed,
    setAgreed,
    error,
    setError,
    ready,
    recovery,
    askCode,
    ...invitation,
  };
}

type Answers = ReturnType<typeof useAnswers>;
type SubmitState = Source & Answers;

function contactFailure(error: unknown) {
  if (error instanceof ApiFailure) {
    if (error.code === "conflict")
      return "联系方式可能已保存或已达到上限。请重试核对，或去管理联系方式。";
    if (error.code === "validation_failed") return "请检查联系方式的格式后重新保存。";
  }
  return "还没确认联系方式是否保存。请重试，我们会先检查已保存的内容。";
}

function failureReason(
  error: unknown,
  created: Recovery | undefined,
  form: Form,
  state: SubmitState,
) {
  if (created) {
    state.setSource(recoveryData(created, form));
    state.setError(contactFailure(error));
  } else state.setError(errorText(error));
}

function useFinish(state: SubmitState) {
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [retryTarget, setRetryTarget] = useState("/events");
  const lock = useRef(false);
  async function finish({ form, pending, recovery }: RegistrationData) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    let created = recovery;
    try {
      created = pending ? await createAccount(pending, form) : recovery;
      saveRetry(created, form);
      await finishContact(created, form, !!recovery);
      clearDraft();
      setLeaving(true);
      window.location.replace(created.target);
    } catch (error) {
      if (error instanceof ApiFailure && ["unauthorized", "forbidden"].includes(error.code)) {
        clearDraft();
        setRetryTarget(!created && pending ? destination(pending, form.code) : "/me#contacts");
        state.setSource("expired");
      } else failureReason(error, created, form, state);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, leaving, retryTarget, finish };
}

function recoveryData(recovery: Recovery, { kind, value }: Form): RegistrationData {
  return { recovery, form: { ...initialForm(), step: 1, kind, value }, restored: false };
}

function submitLabel({ form, recovery, askCode }: Answers, busy: boolean) {
  if (recovery) return busy ? "正在核对…" : "重新保存";
  if (form.step < 2) return "下一步";
  if (busy) return "正在注册…";
  return askCode && form.code ? "进入活动" : "完成注册";
}

export function useRegistration() {
  const source = useRegistrationSource();
  const answers = useAnswers(source);
  const { finish, ...progress } = useFinish({ ...source, ...answers });
  const { data, change, ready, form, recovery } = answers;
  const { busy, leaving } = progress;
  const back = () => {
    if (!busy && !leaving && form.step > 0 && !recovery)
      change({ ...form, step: form.step === 2 ? 1 : 0 });
  };
  const next = (event: FormEvent) => {
    event.preventDefault();
    if (!data || !ready || busy || leaving) return;
    if (!recovery && form.step < 2) return change({ ...form, step: form.step === 0 ? 1 : 2 });
    answers.setError("");
    void finish(data);
  };
  return { ...source, ...answers, ...progress, back, next, label: submitLabel(answers, busy) };
}

export type Registration = ReturnType<typeof useRegistration>;
