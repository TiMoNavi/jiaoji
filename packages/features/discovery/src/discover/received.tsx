import { useState } from "react";
import { HandHeart } from "lucide-react";
import { PersonSheet } from "@jiaoji/blocks";
import {
  Agreement,
  EventProfileDialog,
  readEventPerson,
  useReviewedPeer,
  type EventPerson,
} from "@jiaoji/web-kit/contacts";
import type { Source } from "../person-access";
import { Accept, useAcceptance } from "../swipe/exchange";
import { Buttons } from "./actions";
import { cardText } from "./card-data";
import type { Desk } from "./deck";
import { useGesture } from "./gesture";
import type { Arrival } from "./hand";
import { fallback, portraitOf } from "./portrait";
import { changed } from "./requests";
import "./received.css";

type Props = { desk: Desk; arrival: Arrival };
type Current = Props & { retry: () => void; profile: EventPerson; message: string };
type Approval = ReturnType<typeof useAcceptance>;

function receiptRef({ desk, arrival }: Props) {
  return { ref: { eventId: desk.event, targetId: arrival.id }, grantId: arrival.grantId };
}

function sourceFor(props: Current): Source {
  const { ref, grantId } = receiptRef(props);
  return {
    person: props.profile.brief,
    eventId: ref.eventId,
    load: (id, key, signal) => {
      if (id !== ref.targetId || key || !signal) throw changed();
      return readEventPerson(ref, signal, grantId);
    },
  };
}

function useArrival(props: Current) {
  const { desk, arrival, profile, retry } = props;
  const { name, fields } = cardText(
    { kind: "member", display_name: profile.brief.name, reason: "" },
    profile.card,
  );
  const avatar = portraitOf(desk.event, profile);
  const [open, show] = useState(false);
  const approval = useAcceptance({
    id: arrival.grantId,
    source: sourceFor(props),
    accepted: () => {
      show(false);
      desk.requests.accept(arrival.id, name, arrival.grantId);
    },
    refresh() {
      desk.hand.notify("申请状态有变化，请在收件箱核对。");
      desk.mail.refresh();
      retry();
    },
  });
  const locked = desk.drawer || desk.requests.busy || approval.busy;
  const expand = () => show(true);
  const events = useGesture(
    !locked && !open,
    (side) => (side === "skip" ? desk.skip() : expand()),
    expand,
  );
  const src =
    (!profile.card || profile.card.avatar?.src === avatar) && avatar !== fallback
      ? avatar
      : undefined;
  return { name, fields, src, open, show, approval, locked, expand, events };
}

type View = ReturnType<typeof useArrival>;
function ArrivalFace({ view, message }: { view: View; message: string }) {
  const { name, fields, src, events, locked } = view;
  return (
    <article className="jd-face jd-arrival">
      <button
        type="button"
        className="jd-summary"
        aria-label={"看" + name + "的完整画像和申请理由"}
        disabled={locked}
        {...events}
      >
        <PersonSheet name={name} card={fields} avatar={src} reason="" />
        <span className="jd-arrival-note">
          <span className="jd-inbound">
            <HandHeart size={15} aria-hidden />
            TA 想认识你
          </span>
          <span>{message}</span>
        </span>
        <span className="jd-stamp jd-like" aria-hidden>
          看申请
        </span>
        <span className="jd-stamp jd-pass" aria-hidden>
          跳过
        </span>
      </button>
    </article>
  );
}

function ReceivedPreview({ profile }: { profile: EventPerson }) {
  const info = cardText(
    { kind: "member", display_name: profile.brief.name, reason: "" },
    profile.card,
  );
  return (
    <div className="pp-initial">
      <PersonSheet name={info.name} card={info.fields} reason="" />
    </div>
  );
}
function ArrivalProfile({
  props,
  close,
  approval,
}: {
  props: Current;
  close: () => void;
  approval: Approval;
}) {
  const peer = useReviewedPeer({ ...receiptRef(props), failed: () => props.desk.mail.refresh() });
  return (
    <EventProfileDialog
      peer={peer}
      onClose={close}
      initial={<ReceivedPreview profile={props.profile} />}
      actions={<Accept {...approval} />}
    />
  );
}

function Ready({ props }: { props: Current }) {
  const { desk, message } = props;
  const view = useArrival(props);
  const { locked, approval, open, show, expand } = view;
  return (
    <>
      <ArrivalFace view={view} message={message} />
      <div className="jd-side jd-arrival-actions">
        <div className="jd-instructions">
          <strong>{view.name}想认识你</strong>
          <p>左滑跳过，TA 不会收到提醒。右滑查看完整画像和申请理由。</p>
        </div>
        <Buttons
          desk={desk}
          intent={{
            blocked: locked,
            ready: !locked,
            want: () => void approval.accept(),
            expand,
            skip: desk.skip,
          }}
          label={approval.busy ? "正在处理…" : "同意"}
        />
        <Agreement />
        {approval.error && <p role="alert">{approval.error}</p>}
      </div>
      {open && <ArrivalProfile props={props} close={() => show(false)} approval={approval} />}
    </>
  );
}

export function ReceivedCandidate(props: Props) {
  const { desk } = props;
  const { state, retry } = useReviewedPeer(receiptRef(props));
  if (state.status === "ready" && state.relation.kind === "incoming")
    return (
      <Ready props={{ ...props, profile: state.profile, message: state.relation.message, retry }} />
    );
  if (state.status !== "error")
    return (
      <p className="jd-notice" role="status">
        正在核对本场来信…
      </p>
    );
  return (
    <div className="jd-finish">
      <p role="alert">暂时无法核对这份申请，资料已收起。</p>
      <button
        type="button"
        className="jd-light"
        onClick={() => {
          desk.mail.refresh();
          retry();
        }}
      >
        重新核对
      </button>
      <button type="button" className="jd-light" onClick={desk.skip}>
        先跳过
      </button>
      <a href="/inbox?tab=incoming" className="jd-link">
        查看收件箱
      </a>
    </div>
  );
}
