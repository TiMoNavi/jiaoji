import { useEffect, useRef, type ReactNode } from "react";
import { X, UsersRound } from "lucide-react";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import type { Source } from "../person-access";
import { acceptRequest } from "./requests";
import { usePanelAccess } from "./access";
import "./swipe.css";

type Props = {
  id: string;
  source: Source;
  onAccepted: () => void;
  onCancel: () => void;
  onExpired?: () => void;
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
        <p role="alert">这条推荐已失效，请回到本场重新查看。</p>
      ) : (
        <p role="status">{busy ? "正在确认请求…" : "正在核对本场资料…"}</p>
      )}
      {!busy && (
        <button type="button" className="jr-back" onClick={close}>
          返回
        </button>
      )}
    </section>
  );
}

export function ExchangeConfirmation({ source, id, onAccepted, onCancel, onExpired }: Props) {
  const access = usePanelAccess(source, "confirm", onExpired);
  const { state, post } = access;
  const title = state.phase === "ready" ? "你和" + state.name + "都想认识对方" : "确认交换联系方式";
  const confirm = () => post((signal) => acceptRequest(source, id, signal), onAccepted);
  return (
    <RequestDialog label={title} busy={access.busy} onClose={onCancel}>
      {state.phase !== "ready" ? (
        <Waiting title={title} access={access} close={onCancel} />
      ) : (
        <section className="jr-exchange">
          <button type="button" className="jr-close" aria-label="关闭确认" onClick={onCancel}>
            <X size={19} aria-hidden />
          </button>
          <span className="jr-people">
            <UsersRound size={32} aria-hidden />
          </span>
          <h2>{title}</h2>
          <p>TA 之前向你发过请求。同意后，你们能看到彼此愿意给的联系方式。</p>
          <button type="button" className="jr-accept" onClick={confirm}>
            同意，交换联系方式
          </button>
          <button type="button" className="jr-back" onClick={onCancel}>
            先不交换，接着看
          </button>
        </section>
      )}
    </RequestDialog>
  );
}
