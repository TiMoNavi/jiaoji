import { CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { activeEvents, eventPhase, useSession } from "@jiaoji/web-kit/lib/session";
import {
  Agreement,
  useEventProfile,
  OpeningMessage,
  readRelationship,
  readEventPerson,
  visibleWrite,
  useReviewedPeer,
} from "@jiaoji/web-kit/contacts";
import { decide, destination, type Receipt, type Source } from "./service";
import { checkEditor, EditorChanged, deliverByEditor } from "./editor";
import { useRequest } from "./use-request";

type Draft = { message: string; requestId: string };
type View = { source: Source; eventTitle: string; editor: string };
type Peer = ReturnType<typeof useReviewedPeer>;
type Incoming = { editor: string; id: string; message: string; source: Source; peer: Peer };

function Result({ receipt }: { receipt: Receipt }) {
  return (
    <CloudState role="status" pose="cheer">
      <a className="mail-receipt" href={receipt.href}>
        {receipt.label}
        <ArrowUpRight size={16} />
      </a>
    </CloudState>
  );
}

function useAcceptance(id: string, source: Source, editor: string) {
  const { run, busy, error, value } = useRequest<Receipt>();
  function accept() {
    if (document.hidden || busy || value) return;
    void run((active) =>
      visibleWrite(active, async (signal) => {
        const latest = await readRelationship(source, signal);
        if (latest.kind !== "incoming" || latest.id !== id)
          throw new Error("这条申请已变化，请到收件箱核对。");
        await checkEditor(editor, signal);
        signal.throwIfAborted();
        await decide(id, "accepted", signal);
        return destination(id, "contacts");
      }),
    );
  }
  return { accept, busy, error, value };
}
function Received({ id, message, source, peer, editor }: Incoming) {
  const { accept, busy, error, value } = useAcceptance(id, source, editor);
  const reader = useEventProfile();
  function open() {
    const { eventId, targetId } = source;
    reader.open({ source: { ref: { eventId, targetId }, grantId: id }, onChange: peer.retry });
  }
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
      <button type="button" className="mail-link" onClick={open}>
        完整画像
      </button>
      {actions}
    </>
  );
}

function useSend(source: Source, peer: Peer, editor: string) {
  const draft = useRef<Draft | null>(null);
  const [text, edit] = useState<string>();
  const { run, busy, error, value } = useRequest<Receipt>();
  function send(message: string) {
    if (document.hidden || busy || value) return;
    if (!draft.current || draft.current.message !== message)
      draft.current = { message, requestId: newRequestId() };
    const { requestId } = draft.current;
    void run(async (signal) => {
      try {
        const result = await deliverByEditor(editor, source, message, requestId, signal);
        if (result.tab === "incoming") peer.retry();
        return result;
      } catch (error) {
        if (error instanceof EditorChanged) peer.retry();
        throw error;
      }
    });
  }
  return { send, draft: { value: text, edit }, busy, error, value };
}

function Checking({ peer }: { peer: Peer }) {
  if (peer.state.status !== "error")
    return <CloudState role="status">正在核对申请对象…</CloudState>;
  return (
    <CloudState role="alert" pose="find">
      暂时无法核对本场申请和画像。
      <button className="mail-link" onClick={peer.retry}>
        重试
      </button>
    </CloudState>
  );
}
function Owner(view: View) {
  const { source, editor } = view;
  const [changed, clear] = useState(false);
  const peer = useReviewedPeer({
    ref: source,
    async read(signal) {
      const [profile] = await Promise.all([
        readEventPerson(source, signal),
        checkEditor(editor, signal),
      ]);
      return profile;
    },
    failed(error) {
      if (error instanceof EditorChanged) clear(true);
    },
  });
  if (changed) return <CloudState role="alert">登录账号已变化，请返回活动重新选择。</CloudState>;
  return <VerifiedIntroduction {...view} peer={peer} />;
}
function VerifiedIntroduction({ source, eventTitle, editor, peer }: View & { peer: Peer }) {
  const form = useSend(source, peer, editor);
  const { state } = peer;
  if (state.status !== "ready") return <Checking peer={peer} />;
  if (form.value && form.value.tab !== "incoming") return <Result receipt={form.value} />;
  const { profile, relation } = state;
  if (relation.kind === "incoming")
    return <Received editor={editor} source={source} peer={peer} {...relation} />;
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
      <CloudState role="alert" pose="find">
        {session.message}
        <button className="mail-link" onClick={() => void reload()}>
          重试
        </button>
      </CloudState>
    );
  if (session.state !== "signed-in")
    return <CloudState role="status">正在确认活动资格…</CloudState>;
  const event = activeEvents(session.events).find((event) => event.id === source.eventId);
  if (!event || eventPhase(event) === "ended" || session.account.id === source.targetId)
    return (
      <CloudState role="alert">
        现在无法发出申请，请从活动重新选择。已加的好友仍可在收件箱查看。
      </CloudState>
    );
  return (
    <Owner
      key={session.account.id}
      editor={session.account.id}
      source={source}
      eventTitle={event.title}
    />
  );
}

export function Introduction(source: Source) {
  return (
    <>
      <a href="/inbox" className="mail-link">
        <ArrowLeft size={16} /> 返回收件箱
      </a>
      <h1 className="mail-apply-title">
        <PropIcon name="hands" />
        好友申请
      </h1>
      <article className="mail-card mail-compose">
        <IntroductionAccess source={source} />
      </article>
    </>
  );
}
