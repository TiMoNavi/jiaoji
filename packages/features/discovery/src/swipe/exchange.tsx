import { useEffect, useRef, useState, type ReactNode } from "react";
import { Agreement, visibleWrite } from "@jiaoji/web-kit/contacts";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import type { Source } from "../person-access";
import { acceptRequest, requestProblem } from "./requests";
import type { usePanelAccess } from "./access";
import "./swipe.css";

type DialogProps = { label: string; busy: boolean; onClose: () => void; children: ReactNode };
export function RequestDialog({ label, busy, onClose, children }: DialogProps) {
  const content = useRef<HTMLDivElement>(null);
  // 写入后等待回执，避免 Esc 让用户误以为刚才的操作已取消。
  useEffect(() => {
    const dialog = content.current?.closest("dialog");
    if (!dialog || !busy) return;
    const stay = (event: Event) => event.preventDefault();
    dialog.addEventListener("cancel", stay);
    return () => dialog.removeEventListener("cancel", stay);
  }, [busy]);
  return (
    <PaperDialog
      className="jr-dialog"
      label={label}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div ref={content} aria-busy={busy}>
        {children}
      </div>
    </PaperDialog>
  );
}

type WaitingProps = {
  title: string;
  access: ReturnType<typeof usePanelAccess>;
  close: () => void;
};

export function Waiting({ title, access, close }: WaitingProps) {
  const { state, retry, busy } = access;
  return (
    <section className="jr-waiting">
      <h2>{title}</h2>
      {state.phase === "recheck" ? (
        <div role="alert" className="jr-recheck">
          <p>{state.message}</p>
          {state.inbox && <a href="/inbox">核对收件箱</a>}
          <button type="button" className="jr-accept" onClick={retry}>
            重新核对
          </button>
        </div>
      ) : state.phase === "limited" ? (
        <p role="alert">{state.message}</p>
      ) : state.phase === "expired" ? (
        <p role="alert">
          本场资料已变化，请先到收件箱核对。<a href="/inbox">查看收件箱</a>
        </p>
      ) : (
        <p role="status">{busy ? "正在处理…" : "正在核对本场资料…"}</p>
      )}
      {!busy && (
        <button type="button" className="jr-back" onClick={close}>
          返回
        </button>
      )}
    </section>
  );
}

type Acceptance = { source: Source; id: string; accepted: () => void; refresh: () => void };
export function useAcceptance({ source, id, accepted, refresh }: Acceptance) {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [id],
  );
  async function accept() {
    if (document.hidden || busy || active.current) return;
    const current = (active.current = new AbortController());
    setBusy(true);
    setError("");
    try {
      const limit = AbortSignal.any([current.signal, AbortSignal.timeout(30_000)]);
      await visibleWrite(limit, (signal) => acceptRequest(source, id, signal));
      if (!current.signal.aborted) accepted();
    } catch (error) {
      if (current.signal.aborted) return;
      setError(requestProblem(error));
      refresh();
    } finally {
      if (active.current === current) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return { busy, error, accept };
}

type AcceptProps = ReturnType<typeof useAcceptance>;
export function Accept({ busy, error, accept }: AcceptProps) {
  return (
    <div className="jr-consent">
      <Agreement />
      <button type="button" className="jr-accept" disabled={busy} onClick={accept}>
        {busy ? "正在处理…" : "同意"}
      </button>
      {error && (
        <p role="alert">
          {error}
          <a href="/inbox">核对收件箱</a>
        </p>
      )}
    </div>
  );
}
