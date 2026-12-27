import { useState } from "react";
import { Check, ArrowUpRight, LockKeyhole } from "lucide-react";
import type { Mailbox } from "./mailbox";
import type { Row } from "./rows";

type ItemProps = { row: Row; state: Mailbox };
const format = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const status = {
  pending: "待处理",
  sent: "已发送",
  ignored: "已忽略",
  connected: "已连接",
  unavailable: "当前不可用",
};

function Explanation({ name, review }: { name: string; review: boolean }) {
  return (
    <small>
      <LockKeyhole size={15} />
      {review
        ? `确认和${name}交换？只分享双方各自设为交换后可见的联系方式。`
        : "同意后会通知对方，先不认识不会通知。"}
    </small>
  );
}

export function DecisionButtons({ row, state }: ItemProps) {
  const [review, setReview] = useState(false);
  if (row.state !== "pending") return null;
  const { busy, decide } = state;
  return (
    <div className="mail-decisions">
      <Explanation name={row.name} review={review} />
      <div className="mail-buttons">
        {review ? (
          <>
            <button className="mail-quiet" disabled={busy} onClick={() => setReview(false)}>
              返回
            </button>
            <button
              className="mail-primary"
              disabled={busy}
              onClick={() => decide({ id: row.id, decision: "accepted" })}
            >
              确认同意并交换
            </button>
          </>
        ) : (
          <>
            <button
              className="mail-quiet"
              disabled={busy}
              onClick={() => decide({ id: row.id, decision: "ignored" })}
            >
              先不认识
            </button>
            <button className="mail-primary" disabled={busy} onClick={() => setReview(true)}>
              <Check size={17} />
              同意并交换联系方式
            </button>
          </>
        )}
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
      src={failed || !url ? "/avatars/default-circle.png" : url}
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
      {row.handle && (
        <button className="mail-link" onClick={() => state.setProfile(row)}>
          查看画像 <ArrowUpRight size={15} />
        </button>
      )}
    </header>
  );
}

function ContactStatus({ row, state }: ItemProps) {
  const { Channels, MeetingFeedback } = state.actions;
  if (row.contact)
    return (
      <>
        <Channels contact={row.contact} />
        {row.meeting && <MeetingFeedback {...row.meeting} />}
      </>
    );
  if (row.state === "sent") return <small>对方同意后，你会收到通知。</small>;
  if (row.state === "ignored") return <small>对方不会收到通知。</small>;
  if (row.state === "pending")
    return (
      <footer>
        <DecisionButtons row={row} state={state} />
      </footer>
    );
  return <small>暂时无法查看联系方式，请刷新收件箱。</small>;
}

export function RequestCard({ row, state, eventTitle }: ItemProps & { eventTitle?: string }) {
  const pinned = state.pinned === row.id;
  const message = state.tab !== "contacts" && row.item?.message;
  return (
    <article
      className="mail-card"
      data-contact={row.contact ? "" : undefined}
      aria-current={pinned ? "true" : undefined}
    >
      <div className="mail-context">
        <span>{eventTitle}</span>
        {row.item?.recommendation_id && <span>来自推荐</span>}
        <b data-state={row.state}>{status[row.state]}</b>
      </div>
      <Person row={row} state={state} />
      {message && <p className="mail-note">{message}</p>}
      <ContactStatus row={row} state={state} />
    </article>
  );
}
