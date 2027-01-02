import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure } from "@jiaoji/api-client";
import { Uuid } from "@jiaoji/schema";
import { LOGOUT_SIGNAL, matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import type { DraftStorage } from "./storage";

const reasons = {
  changed: "登录账号已变化，请使用原账号查看。",
  unavailable: "暂时无法核对账号，已收起草稿。请检查网络后重试。",
  conflict: "另一页改过草稿，请刷新后再继续。",
};

type Reason = keyof typeof reasons;
export type Action = {
  owner: string;
  signal: AbortSignal;
  assertCurrent: () => void;
  accountChanged?: () => void;
  accountUnavailable?: (rejected: boolean) => void;
  rechecking?: (checking: boolean) => void;
};

// 这里要区分“已换号”和“没读到有效账号”。后者只暂停，不能因断网清掉本人的名单。
async function confirmOwner(owner: string, active: AbortSignal) {
  const signal = AbortSignal.any([active, AbortSignal.timeout(10000)]);
  const account = await api<{ id?: unknown } | null>("/account/me", "GET", undefined, signal);
  signal.throwIfAborted();
  const id = Uuid.safeParse(account?.id);
  if (!id.success) throw new Error(reasons.unavailable);
  const actual = id.data.toLowerCase();
  if (actual !== owner.toLowerCase() || !matchesPageAccount(actual))
    throw new ApiFailure("unauthorized", reasons.changed);
}

function signedOut(error: unknown) {
  return error instanceof ApiFailure && error.code === "unauthorized";
}

export async function guard(action: Action, refusal?: ApiFailure) {
  action.signal.throwIfAborted();
  action.assertCurrent();
  try {
    await confirmOwner(action.owner, action.signal);
  } catch (error) {
    action.signal.throwIfAborted();
    if (signedOut(error)) {
      action.accountChanged?.();
      throw new Error(reasons.changed);
    }
    action.accountUnavailable?.(!!refusal);
    throw refusal ?? new Error(reasons.unavailable);
  }
  action.signal.throwIfAborted();
  action.assertCurrent();
}

export async function recheck(action: Action, refusal?: ApiFailure) {
  action.signal.throwIfAborted();
  action.rechecking?.(true);
  try {
    await guard(action, refusal);
  } finally {
    if (!action.signal.aborted) action.rechecking?.(false);
  }
}

export function accessDenied(error: unknown): error is ApiFailure {
  return (
    error instanceof ApiFailure &&
    ["unauthorized", "conflict", "forbidden", "not_found", "gone"].includes(error.code)
  );
}

// 同一个冲突码既可能是草稿变化，也可能是核对后刚换了账号。只在拒绝时补查一次。
export async function checkAccess<T>(action: Action, request: Promise<T>) {
  try {
    return await request;
  } catch (error) {
    action.signal.throwIfAborted();
    if (signedOut(error)) action.accountChanged?.();
    else if (accessDenied(error)) await recheck(action, error);
    throw error;
  }
}

// 一路先断线时还要看另一路是否拒绝了当前账号。收到拒绝就立即收起页面。
export async function readBoth<A, B>(action: Action, left: Promise<A>, right: Promise<B>) {
  function failed(error: unknown): never {
    if (!action.signal.aborted && accessDenied(error)) action.rechecking?.(true);
    throw error;
  }
  const [a, b] = await Promise.allSettled([left.catch(failed), right.catch(failed)]);
  if (a.status === "fulfilled" && b.status === "fulfilled") return [a.value, b.value] as const;
  const errors = [a, b].flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  throw errors.find(signedOut) ?? errors.find(accessDenied) ?? errors[0];
}

function listenForAccount(check: () => void, changed: (event: StorageEvent) => void) {
  window.addEventListener("storage", changed);
  window.addEventListener("pageshow", check);
  window.addEventListener("focus", check);
  window.addEventListener("jiaoji-account", check);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("focus", check);
    window.removeEventListener("jiaoji-account", check);
  };
}

function useAccountCheck(owner: string, storage: DraftStorage) {
  const pending = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const paused = useRef(false);
  const [state, setState] = useState<Reason | "checking" | "ready">("ready");
  const [checkingAccess, rechecking] = useState(false);
  const stop = useCallback(
    (reason: Reason, alreadyRejected = false) => {
      paused.current = true;
      reading.current?.abort();
      // 服务器已明确拒绝时，保留原错误供本人恢复后查看。其余请求仍要中止。
      if (!alreadyRejected) pending.current?.abort();
      rechecking(false);
      if (reason === "changed") storage.revoke();
      setState((before) => (before === "changed" ? before : reason));
    },
    [storage],
  );
  const check = useCallback(async () => {
    if (!storage.current()) return stop("conflict");
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    paused.current = true;
    setState("checking");
    try {
      await confirmOwner(owner, controller.signal);
      if (controller.signal.aborted) return;
      if (!storage.current()) return stop("conflict");
      paused.current = false;
      setState("ready");
    } catch (error) {
      if (!controller.signal.aborted) stop(signedOut(error) ? "changed" : "unavailable");
    }
  }, [owner, storage, stop]);
  const canEdit = () => !paused.current && !pending.current && storage.current();
  return { pending, reading, state, stop, check, checkingAccess, rechecking, canEdit };
}

export function useOwner(owner: string, storage: DraftStorage) {
  const { pending, reading, state, stop, check, checkingAccess, rechecking, canEdit } =
    useAccountCheck(owner, storage);
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key === LOGOUT_SIGNAL) stop("changed");
      else if (!storage.current()) stop("conflict");
    }
    const remove = listenForAccount(check, changed);
    return () => {
      pending.current?.abort();
      reading.current?.abort();
      remove();
    };
  }, [pending, reading, storage, check, stop]);
  return {
    pending,
    canEdit,
    stale: state === "ready" || state === "checking" ? "" : reasons[state],
    retry: state === "unavailable" ? check : undefined,
    checking: state === "checking" || checkingAccess,
    controls: {
      accountChanged: () => stop("changed"),
      accountUnavailable: (rejected: boolean) => stop("unavailable", rejected),
      rechecking,
    },
  };
}
