import { useRef, useState } from "react";
import type { OwnedEvent } from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import { useOwner } from "./account";
import { openDraft, type DraftStorage, type Publication } from "./storage";
import { applyFill, blank, missing, separateDraft, type Field, type Form } from "./model";
import { autofill, DraftConflict, publishEvent } from "./publish";

function priorPublication(publication?: Publication) {
  if (!publication) return;
  const message =
    publication === "confirmed"
      ? "活动已发布，请到我的活动核对邀请。"
      : "上次发布结果尚未确认，请到我的活动查看。";
  return new DraftConflict(undefined, message, publication);
}

// 已发布、等待核对或开始另一份草稿后，旧页面留下的按钮不能再改稿或发起请求。
function useSnapshot(storage: DraftStorage) {
  const [snapshot, update] = useState({ form: storage.initial, publication: storage.publication });
  const latest = useRef(snapshot);
  function change(form: Form, publication?: Publication) {
    latest.current = { form, publication };
    update(latest.current);
  }
  return { ...snapshot, change, current: () => latest.current === snapshot };
}

function useDraft(owner: string) {
  const [storage] = useState(() => openDraft(owner));
  const snapshot = useSnapshot(storage);
  const { form, change } = snapshot;
  const [warning, warn] = useState(storage.warning);
  const [restored, show] = useState(storage.restored);
  const [issue, fail] = useState<Error | undefined>(() => priorPublication(storage.publication));
  function edit(next: Partial<Form>) {
    if (!storage.current()) return;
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
  return { ...snapshot, storage, edit, restored, warning, warn, issue, fail, restart, separate };
}

type Draft = ReturnType<typeof useDraft>;

function publicationUpdates(draft: Draft) {
  const { form, storage, warn } = draft;
  function report(signal: AbortSignal, outcome?: Publication) {
    if (signal.aborted || !storage.current()) return;
    draft.change(form, outcome);
    warn(storage.save(form, outcome));
  }
  function failed(signal: AbortSignal, error: unknown) {
    if (signal.aborted) return;
    if (error instanceof DraftConflict && error.publication !== "conflict") {
      report(signal, error.publication);
      if (error.publication === "confirmed") storage.clearRoster();
    } else report(signal);
  }
  return { report, failed };
}

function useActions(owner: string, draft: Draft) {
  const { form, edit, storage, fail } = draft;
  const { pending, stale, checking, retry, controls, canEdit: ready } = useOwner(owner, storage);
  const canChange = () => ready() && draft.current();
  const canEdit = () => canChange() && !draft.publication;
  const [busy, wait] = useState(false);
  const [saved, finish] = useState<OwnedEvent>();
  const { report, failed } = publicationUpdates(draft);
  async function run(action: "idea" | "publish") {
    if (!canEdit()) return;
    pending.current = new AbortController();
    const signal = pending.current.signal;
    const context = { owner, signal, assertCurrent: storage.assertCurrent, ...controls };
    const onPublication = (outcome?: Publication) => report(signal, outcome);
    fail(undefined);
    wait(true);
    try {
      if (action === "idea") {
        const fill = await autofill(form.idea, context);
        if (!signal.aborted) edit(applyFill(form, fill));
      } else {
        const submission = { ...context, storage, warn: draft.warn, onPublication };
        const event = await publishEvent(form, submission);
        signal.throwIfAborted();
        storage.assertCurrent();
        storage.save(null);
        storage.clearRoster();
        finish(event);
      }
    } catch (error) {
      if (action === "publish") failed(signal, error);
      if (!signal.aborted) fail(error instanceof Error ? error : new Error(errorText(error)));
    } finally {
      pending.current = null;
      wait(false);
    }
  }
  return { busy, saved, stale, checking, retry, run, canEdit, canChange };
}

export function useWorkflow(owner: string) {
  const draft = useDraft(owner);
  const { form } = draft;
  const { run, canEdit, canChange, ...status } = useActions(owner, draft);
  const edit = (next: Partial<Form>) => {
    if (canEdit()) draft.edit(next);
  };
  const [field, open] = useState<Field>();
  const next = () => {
    if (!canEdit()) return;
    if (form.step !== 3) return edit({ step: form.step === 1 ? 2 : 3 });
    const gap = missing(form)[0];
    if (gap) return open(gap.field);
    void run("publish");
  };
  const issue =
    draft.issue ??
    (!status.busy && !status.saved ? priorPublication(draft.publication) : undefined);
  const conflict = issue instanceof DraftConflict ? issue : undefined;
  return {
    ...draft,
    ...status,
    edit,
    restart: () => {
      if (canChange()) draft.restart();
    },
    separate: () => {
      if (canChange()) draft.separate();
    },
    issue,
    field,
    open,
    next,
    conflict,
    fill: () => void run("idea"),
  };
}

export type Workflow = ReturnType<typeof useWorkflow>;
