import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Send } from "lucide-react";
import { activeEvents, eventPhase, useSession } from "@jiaoji/web-kit/lib/session";
import { deliver, loadTarget, type Receipt, type Target, type Source } from "./service";
import { useRequest } from "./use-request";

type Draft = { message: string; requestId: string };
type EditorProps = { target: Target; source: Source; eventTitle: string };

function TargetTitle({ target, eventTitle }: Pick<EditorProps, "target" | "eventTitle">) {
  return (
    <>
      <p className="mail-context">{eventTitle}</p>
      <h2>想认识{target.name}</h2>
      {target.handle && (
        <a
          className="mail-link"
          href={"/p/" + encodeURIComponent(target.handle)}
          target="_blank"
          rel="noopener noreferrer"
        >
          查看对方的主页 <ArrowUpRight size={15} />
        </a>
      )}
    </>
  );
}

function useDraft(source: Source) {
  const [message, setMessage] = useState("");
  const [review, setReview] = useState(false);
  const draft = useRef<Draft | null>(null);
  const { run, value, busy, error } = useRequest<Receipt>();
  function confirm() {
    const text = message.trim();
    if (!review || !text || busy || value) return;
    if (!draft.current || draft.current.message !== text)
      draft.current = { message: text, requestId: newRequestId() };
    const { requestId } = draft.current;
    void run((signal) => deliver(source, text, requestId, signal));
  }
  return { message, setMessage, review, setReview, value, busy, error, confirm };
}
type EditorState = ReturnType<typeof useDraft>;
function EditorButtons({ state }: { state: EditorState }) {
  const { review, busy, confirm, setReview, message } = state;
  return (
    <div className="mail-buttons">
      {review ? (
        <>
          <button disabled={busy} className="mail-quiet" onClick={() => setReview(false)}>
            修改
          </button>
          <button className="mail-primary" disabled={busy} onClick={confirm}>
            <Send size={16} />
            {busy ? "发送中…" : "确认发送"}
          </button>
        </>
      ) : (
        <button className="mail-primary" disabled={!message.trim()} onClick={() => setReview(true)}>
          预览介绍
        </button>
      )}
    </div>
  );
}
function DraftMessage({ state }: { state: EditorState }) {
  const { review, message, setMessage, error } = state;
  return (
    <>
      {review ? (
        <p className="mail-note">{message.trim()}</p>
      ) : (
        <label className="mail-editor">
          写给对方的介绍
          <textarea
            maxLength={500}
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="想跟对方聊什么？从一句具体的问题开始吧。"
          />
          <span>{message.length} / 500</span>
        </label>
      )}
      <p>
        对方会看到你的名字和这段介绍。请勿写入私人信息。对方同意后，双方才能看到彼此设为交换后可见的联系方式。
      </p>
      {error && (
        <p role="alert">
          {error} <a href="/inbox">先到收件箱核对</a>
        </p>
      )}
      <EditorButtons state={state} />
    </>
  );
}
function IntroductionEditor({ target, eventTitle, source }: EditorProps) {
  const state = useDraft(source);
  const receipt = state.value;
  return (
    <>
      <TargetTitle target={target} eventTitle={eventTitle} />
      {receipt ? (
        <div role="status">
          <a className="mail-receipt" href={receipt.href}>
            {receipt.label}
            <ArrowUpRight size={16} />
          </a>
        </div>
      ) : (
        <DraftMessage state={state} />
      )}
    </>
  );
}

function VerifiedIntroduction({ source, eventTitle }: { source: Source; eventTitle: string }) {
  const { run, value, busy, error } = useRequest<Target>();
  useEffect(() => {
    void run((signal) => loadTarget(source, signal));
  }, [run, source]);
  if (error)
    return (
      <div role="alert">
        {error}
        <button
          className="mail-link"
          onClick={() => void run((signal) => loadTarget(source, signal))}
        >
          重新核对介绍对象
        </button>
      </div>
    );
  if (!value || busy) return <p role="status">正在核对介绍对象…</p>;
  return <IntroductionEditor source={source} target={value} eventTitle={eventTitle} />;
}

function IntroductionAccess({ source }: { source: Source }) {
  const { session, reload } = useSession();
  if (session.state === "error")
    return (
      <div role="alert">
        {session.message}
        <button className="mail-link" onClick={() => void reload()}>
          重试
        </button>
      </div>
    );
  if (session.state !== "signed-in") return <p role="status">正在确认活动资格…</p>;
  const event = activeEvents(session.events).find((event) => event.id === source.eventId);
  if (!event || eventPhase(event) === "ended" || session.account.id === source.targetId)
    return <p role="alert">现在无法发起这次介绍，请从活动重新选择。已有的连接仍可在收件箱查看。</p>;
  return <VerifiedIntroduction key={session.account.id} source={source} eventTitle={event.title} />;
}

export function Introduction(source: Source) {
  return (
    <>
      <a href="/inbox" className="mail-link">
        <ArrowLeft size={16} /> 返回收件箱
      </a>
      <h1>发起介绍</h1>
      <article className="mail-card mail-compose">
        <IntroductionAccess source={source} />
      </article>
    </>
  );
}
