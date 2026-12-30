import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnedEvent } from "@jiaoji/schema";
import { draftOwner } from "@jiaoji/web-kit/creation-draft";
import { LOGOUT_SIGNAL } from "@jiaoji/web-kit/lib/session";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import { openDraft, type DraftStorage, type Publication } from "./storage";
import { applyFill, blank, missing, separateDraft, type Field, type Form } from "./model";
import { autofill, DraftConflict, publishEvent } from "./publish";

function priorPublication(storage: DraftStorage) {
  if (!storage.publication) return;
  const message =
    storage.publication === "confirmed"
      ? "活动已发布，请到我的活动核对邀请。"
      : "上次发布结果尚未确认，请到我的活动查看。";
  return new DraftConflict(undefined, message, storage.publication);
}

function useDraft(owner: string) {
  const [storage] = useState(() => openDraft(owner));
  const [form, change] = useState(storage.initial);
  const [warning, warn] = useState(storage.warning);
  const [restored, show] = useState(storage.restored);
  const [issue, fail] = useState<Error | undefined>(() => priorPublication(storage));
  function edit(next: Partial<Form>) {
    const updated = { ...form, ...next };
    if (next.join && next.join !== form.join && next.informed === undefined)
      updated.informed = false;
    warn(storage.save(updated));
    change(updated);
    show(false);
    fail(undefined);
  }
  function restart() {
    if (!window.confirm("清空这台设备上本次填写的内容，重新办一场？已经建好的活动和草稿会保留。"))
      return;
    warn(storage.save(null));
    change(blank());
    show(false);
    fail(undefined);
  }
  function separate() {
    if (!window.confirm("原活动会保留，可能已经发布。确认要用当前内容另办一场吗？")) return;
    edit(separateDraft(form));
  }
  return { storage, form, edit, restored, warning, warn, issue, fail, restart, separate };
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

function verifyOwner(
  owner: string,
  active: AbortSignal,
  verified: () => void,
  stop: (reason: string) => void,
  accountChanged: () => void,
) {
  const signal = AbortSignal.any([active, AbortSignal.timeout(10000)]);
  void draftOwner(signal, owner)
    .then(() => {
      if (!active.aborted) verified();
    })
    .catch((reason) => {
      if (active.aborted) return;
      if (reason instanceof ApiFailure && reason.code !== "unauthorized")
        return stop("暂时无法核对账号，请刷新后查看。");
      accountChanged();
    });
}

function useOwner(owner: string, storage: DraftStorage) {
  const pending = useRef<AbortController | null>(null);
  const [stale, block] = useState("");
  const [checking, verify] = useState(false);
  const accountChanged = useCallback(() => {
    pending.current?.abort();
    storage.clearRoster();
    block("登录账号已变化，请使用原账号查看。");
  }, [storage]);
  useEffect(() => {
    let controller: AbortController | undefined;
    function stop(reason: string) {
      pending.current?.abort();
      block(reason);
    }
    function check() {
      if (!storage.current()) return stop("另一页改过草稿，请刷新后再继续。");
      controller?.abort();
      controller = new AbortController();
      verify(true);
      verifyOwner(owner, controller.signal, () => verify(false), stop, accountChanged);
    }
    function changed(event: StorageEvent) {
      if (event.key === LOGOUT_SIGNAL) accountChanged();
      else if (!storage.current()) stop("另一页改过草稿，请刷新后再继续。");
    }
    const remove = listenForAccount(check, changed);
    return () => {
      pending.current?.abort();
      controller?.abort();
      remove();
    };
  }, [owner, storage, accountChanged]);
  return { pending, stale, checking, accountChanged };
}

type Draft = ReturnType<typeof useDraft>;

function usePublication(draft: Draft) {
  const { form, storage, warn } = draft;
  const [result, record] = useState({
    request: storage.initial.request,
    outcome: storage.publication,
  });
  const publication = result.request === form.request ? result.outcome : undefined;
  function report(signal: AbortSignal, outcome?: Publication) {
    record({ request: form.request, outcome });
    if (!signal.aborted) warn(storage.save(form, outcome));
  }
  function failed(signal: AbortSignal, error: unknown) {
    if (error instanceof DraftConflict && error.publication !== "conflict") {
      report(signal, error.publication);
      if (error.publication === "confirmed") storage.clearRoster();
    } else if (!signal.aborted) report(signal);
  }
  return { publication, report, failed };
}

function useActions(owner: string, draft: Draft) {
  const { form, edit, storage, fail } = draft;
  const { pending, stale, checking, accountChanged } = useOwner(owner, storage);
  const [busy, wait] = useState(false);
  const [saved, finish] = useState<OwnedEvent>();
  const { publication, report, failed } = usePublication(draft);
  async function run(action: "idea" | "publish") {
    if (pending.current || stale) return;
    pending.current = new AbortController();
    const signal = pending.current.signal;
    const context = { owner, signal, assertCurrent: storage.assertCurrent, accountChanged };
    const onPublication = (outcome: Publication) => report(signal, outcome);
    fail(undefined);
    wait(true);
    try {
      if (action === "idea") edit(applyFill(form, await autofill(form.idea, context)));
      else {
        const submission = { ...context, storage, warn: draft.warn, onPublication };
        const event = await publishEvent(form, submission);
        signal.throwIfAborted();
        storage.save(null);
        storage.clearRoster();
        finish(event);
      }
    } catch (error) {
      if (error instanceof ApiFailure && error.code === "unauthorized") accountChanged();
      if (action === "publish") failed(signal, error);
      if (!signal.aborted) fail(error instanceof Error ? error : new Error(errorText(error)));
    } finally {
      pending.current = null;
      if (!signal.aborted) wait(false);
    }
  }
  return { busy, saved, stale, checking, publication, run };
}

export function useWorkflow(owner: string) {
  const draft = useDraft(owner);
  const { edit, form } = draft;
  const { busy, saved, stale, checking, publication, run } = useActions(owner, draft);
  const [field, open] = useState<Field>();
  const next = () => {
    if (form.step !== 3) return edit({ step: form.step === 1 ? 2 : 3 });
    const gap = missing(form)[0];
    if (gap) return open(gap.field);
    void run("publish");
  };
  const conflict = draft.issue instanceof DraftConflict ? draft.issue : undefined;
  return {
    ...draft,
    field,
    open,
    next,
    busy,
    saved,
    stale,
    checking,
    publication,
    conflict,
    fill: () => void run("idea"),
  };
}

export type Workflow = ReturnType<typeof useWorkflow>;
