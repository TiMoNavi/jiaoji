import { useState } from "react";
import { Check, ArrowUpRight } from "lucide-react";
import type { Mailbox } from "./mailbox";
import { SMALL_DEFAULT_AVATAR } from "@jiaoji/web-kit/lib/me";
import { Agreement, DisconnectDialog } from "@jiaoji/web-kit/contacts";
import { profileSource, type Row } from "./rows";
import { InvitationCard } from "./invitation-card";
import { SenderActions } from "./sender";
import { Exposed } from "./exposed";

type ItemProps = { row: Row; state: Mailbox };
const format = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const status = {
  pending: "TA 想认识你",
  sent: "已发送",
  ignored: "已跳过",
  connected: "已是好友",
  unavailable: "当前不可用",
};

function revealReceipt(node: HTMLSpanElement | null) {
  node?.scrollIntoView({ block: "nearest", behavior: "instant" });
}

function DeferButton({ row, state }: ItemProps) {
  if (state.deferred === row.id)
    return (
      <span role="status" className="mail-deferred" ref={revealReceipt}>
        <Check size={16} />
        已暂放，TA 不会收到提醒
      </span>
    );
  return (
    <button
      className="mail-quiet"
      disabled={state.busy}
      onClick={() => state.decide({ id: row.id, action: "defer" })}
    >
      先放着
    </button>
  );
}

export function DecisionButtons({ row, state }: ItemProps) {
  if (row.state !== "pending") return null;
  const { busy, decide } = state;
  return (
    <div className="mail-decisions">
      <Agreement />
      <div className="mail-buttons">
        <DeferButton row={row} state={state} />
        <button
          className="mail-quiet"
          disabled={busy}
          onClick={() => decide({ id: row.id, decision: "ignored" })}
        >
          跳过
        </button>
        <button
          className="mail-primary"
          disabled={busy}
          onClick={() => decide({ id: row.id, decision: "accepted" })}
        >
          <Check size={17} />
          同意
        </button>
      </div>
    </div>
  );
}

function Avatar({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <img
      className="mail-face"
      alt=""
      src={failed || !url ? SMALL_DEFAULT_AVATAR : url}
      onError={() => setFailed(true)}
    />
  );
}
function Person({ row, state }: ItemProps) {
  const { item } = row;
  const date = item && Date.parse(item.createdAt);
  return (
    <header>
      <Avatar url={item?.avatar_url} />
      <div className="mail-who">
        <h2>{row.name}</h2>
        {date !== undefined && Number.isFinite(date) && (
          <time dateTime={item?.createdAt}>{format.format(date)}</time>
        )}
      </div>
      {profileSource(row) && (
        <button className="mail-link" onClick={() => state.showProfile(row)}>
          完整画像 <ArrowUpRight size={15} />
        </button>
      )}
    </header>
  );
}

function Disconnect({ row, state }: ItemProps) {
  const [open, show] = useState(false);
  const peer = row.contact?.user_id;
  if (!peer) return null;
  function disconnect() {
    if (!peer || state.busy || document.hidden) return;
    show(false);
    state.decide({ id: row.id, action: "disconnect", peer });
  }
  return (
    <>
      <button type="button" className="mail-quiet" disabled={state.busy} onClick={() => show(true)}>
        解除好友
      </button>
      {open && (
        <DisconnectDialog
          name={row.name}
          busy={state.busy}
          cancel={() => show(false)}
          confirm={disconnect}
        />
      )}
    </>
  );
}

function ContactStatus({ row, state }: ItemProps) {
  const { Channels, MeetingFeedback } = state.actions;
  if (row.contact)
    return (
      <>
        <Channels contact={row.contact} />
        <Disconnect row={row} state={state} />
        {row.meeting && <MeetingFeedback {...row.meeting} />}
      </>
    );
  if (row.state === "sent") return <SenderActions row={row} state={state} />;
  if (row.state === "ignored") return <small>对方不会收到通知。</small>;
  if (row.state === "pending")
    return (
      <footer>
        <DecisionButtons row={row} state={state} />
      </footer>
    );
  return <small>暂时无法查看联系方式，请刷新收件箱。</small>;
}

type RequestProps = ItemProps & { eventTitle?: string; expanded?: boolean };
export function RequestCard({ row, state, eventTitle, expanded }: RequestProps) {
  const pinned = state.pinned === row.id;
  const message = state.tab !== "contacts" && row.item?.message;
  return (
    <article
      ref={state.approval?.id === row.id ? state.approval.reveal : undefined}
      className="mail-card"
      data-contact={row.contact ? "" : undefined}
      data-pending={row.item?.status === "pending" ? "" : undefined}
      aria-current={pinned ? "true" : undefined}
    >
      <div className="mail-context">
        <span>{eventTitle}</span>
        {state.tab === "outgoing" && row.item?.recommendation_id && <span>来自推荐</span>}
        <b data-state={row.state}>{state.deferred === row.id ? "已先放着" : status[row.state]}</b>
      </div>
      <Person row={row} state={state} />
      {(message || row.contact) && (
        <Exposed row={row} tab={state.tab} delayed={expanded}>
          {message && <p className="mail-note">{message}</p>}
          {row.contact && <ContactStatus row={row} state={state} />}
        </Exposed>
      )}
      {row.state === "pending" && <InvitationCard row={row} />}
      {!row.contact && <ContactStatus row={row} state={state} />}
    </article>
  );
}
