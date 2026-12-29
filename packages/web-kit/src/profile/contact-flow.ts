import { useEffect, useRef, useState } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { ContactSectionItem } from "@jiaoji/schema";
import { newRequestId } from "../lib/utils";
import { copyItem, originalReason, performContact, type ContactOperation } from "./contact-actions";
import type { ContactPage } from "./contact-access";
import type { LivePanel } from "./contact-watch";
import { notifyContactChange } from "./contact-events";

export type PanelMode = "hint" | "compose" | "manage" | "supplement" | "disconnect";
type Feedback = { mode?: PanelMode; error?: string; note?: string; busy?: boolean };
type Session = Feedback & { signal: AbortSignal };

function useReason(current?: LivePanel) {
  const [reason, set] = useState<{ signal: AbortSignal; text?: string; error?: string }>();
  const [attempt, increment] = useState(0);
  useEffect(() => {
    if (current?.panel.state !== "incoming" && current?.panel.state !== "outgoing") return;
    const { signal } = current;
    const controller = new AbortController();
    const read = AbortSignal.any([controller.signal, signal]);
    void originalReason({ panel: current.panel, signal: read }).then(
      (text) => {
        if (!read.aborted) set({ signal, text });
      },
      (error) => {
        if (!read.aborted) set({ signal, error: errorText(error) });
      },
    );
    return () => controller.abort();
  }, [current, attempt]);
  function retry() {
    set(undefined);
    increment((n) => n + 1);
  }
  return reason && reason.signal === current?.signal ? { ...reason, retry } : undefined;
}

function useRequestId(current?: LivePanel) {
  const previous = useRef<{ signal: AbortSignal; message: string; requestId: string } | undefined>(
    undefined,
  );
  return (message: string) => {
    const { signal } = current!;
    const attempt = previous.current;
    if (attempt?.message === message && attempt.signal === signal) return attempt.requestId;
    const requestId = newRequestId();
    previous.current = { signal, message, requestId };
    return requestId;
  };
}

function useFeedback(current?: LivePanel) {
  const [session, set] = useState<Session>();
  const data: Feedback = session && session.signal === current?.signal ? session : {};
  const update = (feedback: Feedback) => {
    if (current && !current.signal.aborted) set({ signal: current.signal, ...feedback });
  };
  const note = data.note;
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(
      () => set((old) => (old?.note === note ? undefined : old)),
      4000,
    );
    return () => window.clearTimeout(timer);
  }, [note]);
  return { ...data, update };
}

function copyAction(
  page: ContactPage,
  current: LivePanel | undefined,
  feedback: ReturnType<typeof useFeedback>,
  refresh: () => void,
) {
  return async (item: ContactSectionItem) => {
    if (
      !current ||
      current.signal.aborted ||
      feedback.busy ||
      document.hidden ||
      !("value" in item)
    )
      return;
    feedback.update({ busy: true });
    const result = await copyItem(page, current, item);
    if (current.signal.aborted) return;
    if (result === "请重新打开") return refresh();
    feedback.update({ note: result === "已复制" ? result : result + "　" + item.value });
  };
}

type Work = {
  page: ContactPage;
  current?: LivePanel;
  refresh: (reason?: string) => void;
  changed?: () => void;
  feedback: ReturnType<typeof useFeedback>;
};

function useOperation({ page, current, refresh, changed, feedback }: Work) {
  const { mode, busy, update } = feedback;
  const running = useRef<AbortSignal | undefined>(undefined);
  return async function run(operation: ContactOperation) {
    if (
      !current ||
      current.signal.aborted ||
      busy ||
      document.hidden ||
      running.current === current.signal
    )
      return;
    running.current = current.signal;
    update({ mode, busy: true });
    try {
      await performContact(page, current, operation);
      if (current.signal.aborted) return;
      if (operation.action === "open") return update({ mode: "compose" });
      notifyContactChange();
      refresh();
      changed?.();
    } catch (error) {
      if (current.signal.aborted) return;
      if (
        error instanceof ApiFailure &&
        ["forbidden", "unauthorized", "not_found", "conflict"].includes(error.code)
      )
        return refresh("当前账号、活动或申请状态有变化，请重新核对后再试。");
      update({ mode, error: errorText(error) });
    } finally {
      if (running.current === current.signal) running.current = undefined;
    }
  };
}

export function useContactFlow(
  page: ContactPage,
  current: LivePanel | undefined,
  refresh: (reason?: string) => void,
  changed?: () => void,
) {
  const feedback = useFeedback(current);
  const { mode, busy, update } = feedback;
  const reason = useReason(current);
  const requestId = useRequestId(current);
  const run = useOperation({ page, current, refresh, changed, feedback });
  const send = (message: string) =>
    void run(
      mode === "supplement"
        ? { action: "append", message }
        : { action: "send", message, requestId: requestId(message) },
    );
  const show = (mode?: PanelMode) => !busy && update({ mode });
  return {
    ...feedback,
    page,
    panel: current?.panel,
    run,
    send,
    reason,
    show,
    copy: copyAction(page, current, feedback, refresh),
  };
}
