import { api, ApiFailure } from "@jiaoji/api-client";
import { matchesPageAccount, type Account } from "@jiaoji/web-kit/lib/session";
import type { Actions } from "./refresh";

export function mailboxAccount(actions: Actions, changed: () => void) {
  let owner: string | undefined;
  let expired = false;
  function invalidate(): never {
    if (!expired) {
      expired = true;
      changed();
    }
    throw new Error("登录账号已变化，请重新打开收件箱。");
  }
  async function verify(signal: AbortSignal) {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    try {
      const account = await api<Account>("/account/me", "GET", undefined, limit);
      limit.throwIfAborted();
      const id = account?.id;
      if (!id || typeof id !== "string") throw new Error("暂时无法核对账号");
      if (expired || (owner && id !== owner) || !matchesPageAccount(id)) invalidate();
      owner = id;
    } catch (error) {
      limit.throwIfAborted();
      if (owner && error instanceof ApiFailure && error.code === "unauthorized") invalidate();
      throw error;
    }
  }
  async function list(signal = new AbortController().signal) {
    if (!owner) await verify(signal);
    const data = await actions.list(signal);
    signal.throwIfAborted();
    await verify(signal);
    return data;
  }
  return { actions: { ...actions, list }, verify };
}

type FocusCheck = {
  verify: (signal: AbortSignal) => Promise<void>;
  checking: (pending: boolean) => void;
  fail: () => void;
};

// 两个窗口可能始终同时可见。只处理真实的窗口切换，控件之间移动焦点不触发。
export function watchMailboxFocus({ verify, checking, fail }: FocusCheck) {
  let left = false;
  let current: AbortController | undefined;
  function blur() {
    left = !document.hidden;
  }
  function hide() {
    if (!document.hidden) return;
    left = false;
    current?.abort();
    checking(false);
  }
  async function focus() {
    if (!left || document.hidden) return;
    left = false;
    current?.abort();
    const operation = (current = new AbortController());
    checking(true);
    try {
      await verify(operation.signal);
    } catch {
      if (!operation.signal.aborted) fail();
    } finally {
      if (!operation.signal.aborted) checking(false);
    }
  }
  window.addEventListener("blur", blur);
  window.addEventListener("focus", focus);
  document.addEventListener("visibilitychange", hide);
  return () => {
    current?.abort();
    window.removeEventListener("blur", blur);
    window.removeEventListener("focus", focus);
    document.removeEventListener("visibilitychange", hide);
  };
}
