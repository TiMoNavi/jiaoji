import { useEffect, useRef, useState } from "react";
import type { OwnedEvent } from "@jiaoji/schema";
import { draftOwner } from "@jiaoji/web-kit/creation-draft";
import { LOGOUT_SIGNAL } from "@jiaoji/web-kit/lib/session";
import { errorText } from "@jiaoji/api-client";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { openDraft, type DraftStorage } from "./storage";
import { applyFill, blank, missing, type Field, type Form } from "./model";
import { autofill, DraftConflict, publishEvent } from "./publish";

function useDraft(owner: string) {
  const [storage] = useState(() => openDraft(owner));
  const [form, change] = useState(storage.initial);
  const [warning, warn] = useState(storage.warning);
  const [restored, show] = useState(storage.restored);
  const [issue, fail] = useState<Error>();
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
    if (!window.confirm("保留原活动，用当前预览另办一场？请核对后再点发布。")) return;
    edit({ request: newRequestId(), informed: false });
  }
  return { storage, form, edit, restored, warning, issue, fail, restart, separate };
}

function useOwner(owner: string, storage: DraftStorage) {
  const pending = useRef<AbortController | null>(null);
  const [stale, block] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    function stop(reason: string) {
      pending.current?.abort();
      block(reason);
    }
    function check() {
      if (!storage.current()) return stop("另一页改过草稿，请刷新后再继续。");
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
      void draftOwner(signal, owner).catch((reason) => {
        if (!controller.signal.aborted) stop(errorText(reason));
      });
    }
    function changed(event: StorageEvent) {
      if (event.key === LOGOUT_SIGNAL || !storage.current()) stop("登录账号或草稿已变化。");
    }
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    window.addEventListener("jiaoji-account", check);
    return () => {
      pending.current?.abort();
      controller.abort();
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("jiaoji-account", check);
    };
  }, [owner, storage]);
  return { pending, stale };
}

function useActions(owner: string, draft: ReturnType<typeof useDraft>) {
  const { form, edit, storage, fail } = draft;
  const { pending, stale } = useOwner(owner, storage);
  const [busy, wait] = useState(false);
  const [saved, finish] = useState<OwnedEvent>();
  async function run(action: "idea" | "publish") {
    if (pending.current || stale) return;
    const controller = new AbortController();
    pending.current = controller;
    const context = { owner, signal: controller.signal, assertCurrent: storage.assertCurrent };
    fail(undefined);
    wait(true);
    try {
      if (action === "idea") edit(applyFill(form, await autofill(form.idea, context)));
      else {
        const event = await publishEvent(form, context);
        storage.save(null);
        finish(event);
      }
    } catch (error) {
      if (!controller.signal.aborted)
        fail(error instanceof Error ? error : new Error(errorText(error)));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }
  return { busy, saved, stale, run };
}

export function useWorkflow(owner: string) {
  const draft = useDraft(owner);
  const { edit, form } = draft;
  const { busy, saved, stale, run } = useActions(owner, draft);
  const [field, open] = useState<Field>();
  const next = () => {
    if (form.step !== 3) return edit({ step: form.step === 1 ? 2 : 3 });
    const gap = missing(form)[0];
    if (gap) return open(gap.field);
    void run("publish");
  };
  const conflict = draft.issue instanceof DraftConflict ? draft.issue.eventId : undefined;
  return {
    ...draft,
    field,
    open,
    next,
    busy,
    saved,
    stale,
    conflict,
    fill: () => void run("idea"),
  };
}

export type Workflow = ReturnType<typeof useWorkflow>;
