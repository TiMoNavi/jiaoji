import type { ReactNode } from "react";
import { loginUrl } from "@jiaoji/api-client";
import type { ProfileContactSection } from "@jiaoji/schema";
import { PaperDialog } from "../components/flow/profile-overlay";
import { Agreement, OpeningMessage } from "../opening-message";
import { applicationPeer } from "./contact-access";
import type { useContactFlow } from "./contact-flow";
import "./contact-bar.css";

type Flow = ReturnType<typeof useContactFlow>;
type Reader = { name: string; flow: Flow };
type Bar = Reader & {
  close?: () => void;
  jump: () => void;
  retry: () => void;
  error?: string;
  extra?: ReactNode;
};

type DisconnectProps = {
  name: string;
  busy?: boolean;
  error?: string;
  confirm: () => void;
  cancel: () => void;
};

export function DisconnectDialog({ name, busy, error, confirm, cancel }: DisconnectProps) {
  const title = "解除和" + name + "的好友？";
  return (
    <PaperDialog className="jj-contact-dialog" label={title} onClose={cancel}>
      <h2>{title}</h2>
      <p>解除后，双方为好友开放的联系方式会重新遮住。对方已经存下来的收不回来。</p>
      {error && <p role="alert">{error}</p>}
      <div className="contact-buttons">
        <button type="button" disabled={busy} onClick={cancel}>
          不解除
        </button>
        <button type="button" className="contact-primary" disabled={busy} onClick={confirm}>
          解除好友
        </button>
      </div>
    </PaperDialog>
  );
}

export function lockedHint(state: ProfileContactSection["state"], name: string) {
  switch (state) {
    case "guest":
      return "登录后可以申请查看";
    case "different":
      return "参加同一场活动后，可以申请";
    case "outgoing":
      return "已申请，" + name + "同意后可以查看";
    case "incoming":
      return "你同意后，双方都能查看";
    case "available":
      return name + "同意后可以查看";
    default:
      return "TA 还没有开放这项联系方式。";
  }
}

function Primary({
  flow,
  children,
  onClick,
}: {
  flow: Flow;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="contact-primary" type="button" disabled={flow.busy} onClick={onClick}>
      {children}
    </button>
  );
}

function Apply({ flow }: { flow: Flow }) {
  return (
    <Primary flow={flow} onClick={() => void flow.run({ action: "open" })}>
      想认识
    </Primary>
  );
}

function Manage({ flow }: Reader) {
  return (
    <>
      <p className="contact-original">
        {flow.reason?.text ?? flow.reason?.error ?? "正在核对申请…"}
      </p>
      <div className="contact-buttons">
        {flow.reason?.error && (
          <button type="button" disabled={flow.busy} onClick={flow.reason.retry}>
            重试
          </button>
        )}
        {!flow.panel?.supplemented && (
          <button type="button" disabled={flow.busy} onClick={() => flow.show("supplement")}>
            补一句
          </button>
        )}
        <button
          type="button"
          disabled={flow.busy}
          onClick={() => void flow.run({ action: "withdraw" })}
        >
          撤回申请
        </button>
        <Primary flow={flow} onClick={() => flow.show()}>
          知道了
        </Primary>
      </div>
    </>
  );
}

function Prompt({ name, flow }: Reader) {
  const { mode, panel, show } = flow;
  if (!panel) return null;
  const title = mode === "manage" ? "已申请，等" + name + "同意" : lockedHint(panel.state, name);
  return (
    <PaperDialog label={title} className="jj-contact-dialog" onClose={() => show()}>
      <h2>{title}</h2>
      {flow.error && <p role="alert">{flow.error}</p>}
      {mode === "manage" ? (
        <Manage name={name} flow={flow} />
      ) : (
        <>
          {mode === "hint" && panel.state === "available" && (
            <p>先发一个好友申请，说说你为什么想认识 TA。</p>
          )}
          <div className="contact-buttons">
            <button type="button" disabled={flow.busy} onClick={() => show()}>
              知道了
            </button>
            {mode === "hint" && panel.state === "available" && <Apply flow={flow} />}
          </div>
        </>
      )}
    </PaperDialog>
  );
}

function Popup({ flow, name }: Reader) {
  const { mode, page, panel } = flow;
  if (!mode || !panel) return null;
  if (mode === "disconnect")
    return (
      <DisconnectDialog
        name={name}
        busy={flow.busy}
        error={flow.error}
        cancel={() => flow.show()}
        confirm={() => void flow.run({ action: "disconnect" })}
      />
    );
  if (mode !== "compose" && mode !== "supplement") return <Prompt name={name} flow={flow} />;
  const supplement = mode === "supplement";
  const close = () => flow.show();
  return (
    <PaperDialog
      className="jj-contact-dialog"
      label={(supplement ? "补一句给" : "想认识") + name}
      onClose={close}
    >
      <OpeningMessage
        source={supplement ? undefined : applicationPeer(page, panel)}
        supplement={supplement}
        name={name}
        busy={!!flow.busy}
        error={flow.error}
        onSend={flow.send}
        onCancel={close}
      />
    </PaperDialog>
  );
}

function Incoming({ flow }: Bar) {
  const reason = flow.reason;
  if (reason?.error)
    return (
      <span role="alert">
        {reason.error}{" "}
        <button type="button" onClick={reason.retry}>
          重试
        </button>
      </span>
    );
  if (!reason?.text) return <span role="status">正在核对来信…</span>;
  return (
    <>
      <button
        type="button"
        disabled={flow.busy}
        onClick={() => void flow.run({ action: "ignored" })}
      >
        跳过
      </button>
      <Primary flow={flow} onClick={() => void flow.run({ action: "accepted" })}>
        同意
      </Primary>
    </>
  );
}

function Pending({ error, retry }: Bar) {
  if (!error) return <span role="status">正在核对联系方式…</span>;
  return (
    <span role="alert">
      {error}{" "}
      <button type="button" onClick={retry}>
        重试
      </button>
    </span>
  );
}

function Login({ flow }: Reader) {
  const surface = flow.page.surface;
  if (!("handle" in surface)) return null;
  return (
    <a className="contact-primary" href={loginUrl("/p/" + encodeURIComponent(surface.handle))}>
      登录后申请认识
    </a>
  );
}

function Controls(props: Bar) {
  const { flow, jump, extra } = props;
  const { panel, show } = flow;
  if (!panel) return <Pending {...props} />;
  switch (panel.state) {
    case "guest":
      return <Login {...props} />;
    case "different":
      return <span>参加同一场活动后，可以申请</span>;
    case "available":
      return (
        <>
          {extra}
          <Apply flow={flow} />
        </>
      );
    case "outgoing":
      return (
        <button type="button" onClick={() => show("manage")}>
          已申请，等 TA 同意
        </button>
      );
    case "incoming":
      return <Incoming {...props} />;
    case "friend":
      return (
        <>
          <button type="button" onClick={() => show("disconnect")}>
            解除好友
          </button>
          <Primary flow={flow} onClick={jump}>
            看联系方式
          </Primary>
        </>
      );
    case "self":
      return <a href="/me#contacts">管理我的联系方式</a>;
  }
}

export function ContactBar(props: Bar) {
  const { flow, close, name } = props;
  const incoming = flow.panel?.state === "incoming";
  return (
    <footer className="paper-actions jj-contact-bar">
      {incoming && flow.reason?.text && (
        <>
          <p className="jj-received-note">
            <strong>TA 想认识你</strong>
            {flow.reason.text}
          </p>
          <Agreement />
        </>
      )}
      {flow.error && !flow.mode && <p role="alert">{flow.error}</p>}
      {flow.note && (
        <p className="contact-notice" role="status">
          {flow.note}
        </p>
      )}
      <div className="jj-profile-buttons contact-buttons">
        {close && (
          <button type="button" className="jj-profile-close" onClick={close}>
            关闭
          </button>
        )}
        <Controls {...props} />
      </div>
      <Popup flow={flow} name={name} />
    </footer>
  );
}
