import { useEffect, useState } from "react";
import type { ContactChannel, ContactCodeSettings } from "@jiaoji/schema";
import { contactsApi } from "@jiaoji/web-kit/lib/me";
import { contactChangeSignal, notifyContactChange } from "@jiaoji/web-kit/contacts";
import { errorText, readContactCodeSettings } from "@jiaoji/api-client";
import { checkOwner, PreviewAccount } from "../preview-account";

type Entries = { items: ContactChannel[]; codes: ContactCodeSettings };
type Directory = { owner: PreviewAccount; data?: Entries; error?: string };
type Display = { update: (directory?: Directory) => void; checking: (pending: boolean) => void };

export function contactCount(data?: Entries) {
  return data ? data.items.length + data.codes.items.length : null;
}

async function readDirectory(owner: PreviewAccount, signal: AbortSignal): Promise<Entries> {
  const codes = await readContactCodeSettings(signal);
  signal.throwIfAborted();
  checkOwner(owner.id, codes.user_id);
  const items = await contactsApi.list(signal);
  signal.throwIfAborted();
  await owner.verify(signal);
  return { items, codes };
}

/** 文字接口没有账号字段，先核对二维码设置的归属，再复核读完时的本人。 */
export function watchDirectory(userId: string, { update, checking }: Display) {
  const owner = new PreviewAccount(userId, (state) => {
    checking(state === "checking");
    if (state === "changed" || state === "failed") {
      const error =
        state === "changed" ? "登录账号已变化，请重新打开联系方式。" : "无法核对当前账号，请重试。";
      update({ owner, error });
    }
  });
  const stop = owner.watch();
  let request: AbortController | undefined;
  function load() {
    if (owner.signal.aborted) return;
    request?.abort();
    const current = (request = new AbortController());
    const scope = AbortSignal.any([owner.signal, current.signal]);
    update();
    void readDirectory(owner, AbortSignal.any([scope, AbortSignal.timeout(15_000)])).then(
      (data) => {
        if (!scope.aborted) update({ owner, data });
      },
      (error) => {
        if (!scope.aborted) update({ owner, error: errorText(error) });
      },
    );
  }
  load();
  const changed = (event: StorageEvent) => {
    if (event.key === contactChangeSignal) load();
  };
  window.addEventListener("storage", changed);
  return () => {
    request?.abort();
    window.removeEventListener("storage", changed);
    stop?.();
  };
}

export function useChannels(userId?: string) {
  const [result, setResult] = useState<Directory>();
  const [checking, setChecking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setChecking(false);
    setResult(undefined);
    if (userId) return watchDirectory(userId, { update: setResult, checking: setChecking });
  }, [userId, attempt]);
  const current = result?.owner.id === userId ? result : undefined;
  const { owner, data } = current ?? {};
  const retry = () => {
    setResult(undefined);
    setAttempt((n) => n + 1);
  };
  function save(change: Partial<Entries>) {
    if (!owner || owner.signal.aborted) return;
    notifyContactChange();
    setResult((previous) =>
      previous?.owner === owner && previous.data
        ? { owner, data: { ...previous.data, ...change } }
        : previous,
    );
  }
  return {
    owner,
    items: data?.items ?? [],
    codes: data?.codes,
    count: checking ? null : contactCount(data),
    checking,
    loading: !current,
    error: current?.error,
    retry,
    onChange: (items: ContactChannel[]) => save({ items }),
    onCodes: (codes: ContactCodeSettings) => save({ codes }),
  };
}
