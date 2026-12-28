import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { activeEvents, eventPhase, useSession } from "@jiaoji/web-kit/lib/session";
import {
  Agreement,
  EventProfileDialog,
  OpeningMessage,
  readRelationship,
  useReviewedPeer,
} from "@jiaoji/web-kit/contacts";
import { decide, deliver, destination, loadTarget, type Receipt, type Source } from "./service";
import { useRequest } from "./use-request";

type Draft = { message: string; requestId: string };
type View = { source: Source; eventTitle: string };
type Peer = ReturnType<typeof useReviewedPeer>;
type Incoming = { id: string; message: string; source: Source; peer: Peer };

function Result({ receipt }: { receipt: Receipt }) {
  return (
    <div role="status">
      <a className="mail-receipt" href={receipt.href}>
        {receipt.label}
        <ArrowUpRight size={16} />
      </a>
    </div>
  );
}

function useAcceptance(id: string, source: Source) {
  const { run, busy, error, value } = useRequest<Receipt>();
  const [open, show] = useState(false);
  function accept() {
    if (document.hidden || busy || value) return;
    void run(async (signal) => {
      const latest = await readRelationship(source, signal);
      if (latest.kind !== "incoming" || latest.id !== id)
        throw new Error("这条申请已变化，请到收件箱核对。");
      signal.throwIfAborted();
      await decide(id, "accepted", signal);
      return destination(id, "contacts");
    });
  }
  return { accept, busy, error, value, open, show };
}
function Received({ id, message, source, peer }: Incoming) {
  const { accept, busy, error, value, open, show } = useAcceptance(id, source);
  if (value) return <Result receipt={value} />;
  const actions = (
    <div className="mail-decisions">
      <Agreement />
      <div className="mail-buttons">
        <button type="button" className="mail-primary" disabled={busy} onClick={accept}>
          同意
        </button>
      </div>
      {error && (
        <p role="alert">
          {error} <a href="/inbox">核对收件箱</a>
        </p>
      )}
    </div>
  );
  return (
    <>
      <h2>TA 想认识你</h2>
      <p className="mail-note">{message}</p>
      <button type="button" className="mail-link" onClick={() => show(true)}>
        完整画像
      </button>
      {actions}
      {open && <EventProfileDialog peer={peer} onClose={() => show(false)} actions={actions} />}
    </>
  );
}

function useSend(source: Source, peer: Peer) {
  const draft = useRef<Draft | null>(null);
  const [text, edit] = useState<string>();
  const { run, busy, error, value } = useRequest<Receipt>();
  function send(message: string) {
    if (document.hidden || busy || value) return;
    if (!draft.current || draft.current.message !== message)
      draft.current = { message, requestId: newRequestId() };
    const { requestId } = draft.current;
    void run(async (signal) => {
      await loadTarget(source, signal);
      signal.throwIfAborted();
      const result = await deliver(source, message, requestId, signal);
      if (result.tab === "incoming") peer.retry();
      return result;
    });
  }
  return { send, draft: { value: text, edit }, busy, error, value };
}

function Checking({ peer }: { peer: Peer }) {
  if (peer.state.status !== "error") return <p role="status">正在核对申请对象…</p>;
  return (
    <p role="alert">
      暂时无法核对本场申请和画像。
      <button className="mail-link" onClick={peer.retry}>
        重试
      </button>
    </p>
  );
}
function VerifiedIntroduction({ source, eventTitle }: View) {
  const peer = useReviewedPeer({ ref: source });
  const form = useSend(source, peer);
  const { state } = peer;
  if (form.value && form.value.tab !== "incoming") return <Result receipt={form.value} />;
  if (state.status !== "ready") return <Checking peer={peer} />;
  const { profile, relation } = state;
  if (relation.kind === "incoming") return <Received source={source} peer={peer} {...relation} />;
  if (form.value) return <Result receipt={form.value} />;
  if (relation.kind !== "none") {
    const tab =
      relation.kind === "elsewhere"
        ? relation.tab
        : relation.kind === "friend"
          ? "contacts"
          : "outgoing";
    return <Result receipt={destination(relation.id, tab)} />;
  }
  return (
    <>
      <p className="mail-context">{eventTitle}</p>
      <OpeningMessage
        source={source}
        name={profile.brief.name}
        busy={form.busy}
        draft={form.draft}
        onSend={form.send}
        error={form.error}
        onCancel={() => window.location.assign("/inbox")}
      />
      {form.error && <a href="/inbox">先到收件箱核对</a>}
    </>
  );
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
    return <p role="alert">现在无法发出申请，请从活动重新选择。已加的好友仍可在收件箱查看。</p>;
  return <VerifiedIntroduction key={session.account.id} source={source} eventTitle={event.title} />;
}

export function Introduction(source: Source) {
  return (
    <>
      <a href="/inbox" className="mail-link">
        <ArrowLeft size={16} /> 返回收件箱
      </a>
      <h1>好友申请</h1>
      <article className="mail-card mail-compose">
        <IntroductionAccess source={source} />
      </article>
    </>
  );
}
