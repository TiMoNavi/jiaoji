import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, UsersRound } from "lucide-react";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import type { Source } from "../person-access";
import { acceptRequest, requestProblem } from "./requests";
import "./swipe.css";

type Props = {
  id: string;
  source: Source;
  onAccepted: () => void;
  onCancel: () => void;
};

type DialogProps = { label: string; busy: boolean; onClose: () => void; children: ReactNode };
export function RequestDialog({ label, busy, onClose, children }: DialogProps) {
  const content = useRef<HTMLDivElement>(null);
  // 已点同意后的网络请求未必能撤回。等服务明确回复，避免误报“先不交换”。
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

export function useSubmit() {
  const active = useRef<AbortController | null>(null);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  async function submit<T>(
    request: (signal: AbortSignal) => Promise<T>,
    done: (result: T) => void,
  ) {
    if (active.current) return;
    const controller = (active.current = new AbortController());
    wait(true);
    warn("");
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      const result = await request(signal);
      if (!controller.signal.aborted) done(result);
    } catch (problem) {
      if (!controller.signal.aborted) warn(requestProblem(problem));
    } finally {
      if (!controller.signal.aborted) wait(false);
      active.current = null;
    }
  }
  return { busy, error, submit };
}

export function ExchangeConfirmation({ source, id, onAccepted, onCancel }: Props) {
  const { busy, error, submit } = useSubmit();
  const title = "你和" + source.person.name + "都想认识对方";
  const confirm = () => submit((signal) => acceptRequest(source, id, signal), onAccepted);
  return (
    <RequestDialog label={title} busy={busy} onClose={onCancel}>
      <section className="jr-exchange">
        <button
          type="button"
          className="jr-close"
          disabled={busy}
          aria-label="关闭确认"
          onClick={onCancel}
        >
          <X size={19} aria-hidden />
        </button>
        <span className="jr-people">
          <UsersRound size={32} aria-hidden />
        </span>
        <h2>{title}</h2>
        <p>TA 之前向你发过请求。同意后，你们能看到彼此愿意给的联系方式。</p>
        {error && (
          <p role="alert">
            {error} <a href="/inbox">核对收件箱</a>
          </p>
        )}
        <button type="button" className="jr-accept" disabled={busy} onClick={confirm}>
          {busy ? "正在确认…" : "同意，交换联系方式"}
        </button>
        <button type="button" className="jr-back" disabled={busy} onClick={onCancel}>
          先不交换，接着看
        </button>
      </section>
    </RequestDialog>
  );
}
