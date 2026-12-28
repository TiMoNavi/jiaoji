"use client";
import { Inbox, RefreshCw, UsersRound, Send, ShieldCheck } from "lucide-react";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { EventProfileDialog, useReviewedPeer } from "@jiaoji/web-kit/contacts";
import { profileSource, type Row } from "./rows";
import { useSession } from "@jiaoji/web-kit/lib/session";
import { readRoute, type Query, type ListScope } from "./route";
import { useMailbox, type Features, type Mailbox } from "./mailbox";
import { DecisionButtons, RequestCard } from "./request";
import { InboxPanelRows, type PanelProps } from "./panel";
import "./inbox.css";
import "./details.css";
import "./invitation.css";

const tabs = [
  { label: "收到的", key: "incoming", icon: Inbox, empty: "还没有收到好友申请" },
  { label: "发出的", key: "outgoing", icon: Send, empty: "还没有发出好友申请" },
  {
    label: "好友",
    key: "contacts",
    icon: UsersRound,
    empty: "成为好友后，可以在这里查看联系方式",
  },
] as const;

function InboxNav({ state }: { state: Mailbox }) {
  const { tab, choose, pending, busy, load } = state;
  return (
    <>
      <header className="mail-title">
        <h1>收件箱</h1>
        <button aria-label="刷新收件箱" title="刷新收件箱" disabled={busy} onClick={load}>
          <RefreshCw size={18} />
        </button>
      </header>
      <nav className="mail-tabs" aria-label="好友申请">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            aria-pressed={tab === key}
            disabled={busy && !!state.data}
            onClick={() => choose(key)}
          >
            <Icon size={17} />
            {label}
            {key === "incoming" && pending > 0 && (
              <b aria-label={`共 ${pending} 条待处理`}>{pending}</b>
            )}
          </button>
        ))}
      </nav>
    </>
  );
}

function Backlog({ state }: { state: Mailbox }) {
  if (!state.paused) return null;
  return (
    <aside className="mail-backlog" role="status">
      <strong>还有 {state.pending} 条申请待处理</strong>
      <p>待处理的申请已达到上限。处理后，你就可以继续被推荐。</p>
      {(state.scope.eventId || state.tab !== "incoming" || state.pinned) && (
        <a href="/inbox">查看全部待处理</a>
      )}
    </aside>
  );
}
function InboxStatus({ state, compact = false }: { state: Mailbox; compact?: boolean }) {
  const { busy, data, rows, tab, error, notice, stale } = state;
  return (
    <>
      {busy && (!compact || !data) && <p role="status">正在更新收件箱…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && (!compact || !state.deferred) && (
        <p role="status" className="mail-notice">
          {notice}
        </p>
      )}
      {data && stale && (
        <p role="alert">
          这条申请已更新或失效。<a href="/inbox">查看全部收件箱</a>
        </p>
      )}
      {data && !stale && rows.length === 0 && (
        <div className="mail-empty">
          <Inbox size={34} />
          {tabs.find((item) => item.key === tab)?.empty}
        </div>
      )}
    </>
  );
}

function RequestList({ state }: { state: Mailbox }) {
  const { session, reload } = useSession();
  const all =
    session.state === "signed-in" ? [...session.events.joined, ...session.events.organized] : [];
  const titles = new Map(all.map((event) => [event.id, event.title]));
  const { eventId } = state.scope;
  return (
    <>
      {eventId && (
        <div className="mail-scope">
          <strong>{titles.get(eventId) || "本场申请"}</strong>
          <a href="/inbox">所有活动</a>
        </div>
      )}
      {session.state === "error" && (
        <p role="alert">
          活动名称暂不可用。
          <button className="mail-link" onClick={() => void reload()}>
            重新读取
          </button>
        </p>
      )}
      <InboxStatus state={state} />
      {state.rows.map((row) => (
        <RequestCard
          key={row.id}
          row={row}
          state={state}
          eventTitle={!eventId && row.item?.event_id ? titles.get(row.item.event_id) : undefined}
        />
      ))}
    </>
  );
}

function Profile({ state }: { state: Mailbox }) {
  const row = state.profile;
  const source = row && profileSource(row);
  if (!row || !source) return null;
  return <CurrentProfile key={row.id} row={row} source={source} state={state} />;
}

function CurrentProfile({
  state,
  source,
  row,
}: {
  state: Mailbox;
  source: NonNullable<ReturnType<typeof profileSource>>;
  row: Row;
}) {
  const peer = useReviewedPeer(source);
  return (
    <EventProfileDialog
      peer={peer}
      initial={<h2>{row.name}</h2>}
      onClose={() => state.setProfile(null)}
      actions={row.state === "pending" && <DecisionButtons row={row} state={state} />}
    />
  );
}

function MailboxView({ contacts, scope }: { contacts: Features; scope: ListScope }) {
  const state = useMailbox(contacts, scope);
  return (
    <>
      <InboxNav state={state} />
      <Backlog state={state} />
      <section
        ref={state.list}
        className="mail-list"
        data-checking={state.checking || undefined}
        aria-label="申请记录"
        aria-busy={state.busy || state.checking}
      >
        <RequestList state={state} />
      </section>
      <aside className="mail-privacy">
        <ShieldCheck size={18} />
        <div>
          成为好友后，双方可以看到彼此愿意给好友看的联系方式。
          <a href="/me#contacts">管理我的联系方式</a>
        </div>
      </aside>
      <Profile state={state} />
    </>
  );
}

export function InboxPanelContent(props: PanelProps & { contacts: Features }) {
  return <PanelView key={props.eventId + "/" + props.tab} {...props} />;
}

function PanelView({ contacts, eventId, tab, onChange }: PanelProps & { contacts: Features }) {
  const state = useMailbox(contacts, { eventId, tab }, onChange);
  return (
    <div className="mail-page mail-panel">
      <section
        className="mail-list"
        ref={state.list}
        data-checking={state.checking || undefined}
        aria-busy={state.busy || state.checking}
        aria-label={tab === "incoming" ? "想认识我的" : "我想认识的"}
      >
        <InboxStatus state={state} compact />
        {state.error && (
          <button className="mail-link" disabled={state.busy} onClick={state.load}>
            刷新收件箱
          </button>
        )}
        <InboxPanelRows state={state} />
      </section>
      <a className="mail-link" href={`/inbox?event_id=${encodeURIComponent(eventId)}&tab=${tab}`}>
        在收件箱里查看
      </a>
      <Profile state={state} />
    </div>
  );
}

export type { PanelProps } from "./panel";

export function InboxContent({ contacts, query = {} }: { contacts: Features; query?: Query }) {
  const route = readRoute(query);
  const key = JSON.stringify(route);
  return (
    <Shell current="inbox">
      <main className="mail-page">
        <div className={route.type === "list" ? "mail-frame mail-grid" : "mail-frame"}>
          {route.type === "list" && <MailboxView key={key} contacts={contacts} scope={route} />}
          {route.type === "compose" && <contacts.Introduction key={key} {...route} />}
          {route.type === "invalid" && (
            <p role="alert">
              链接不完整，请从活动重新打开，或<a href="/inbox">查看收件箱</a>。
            </p>
          )}
        </div>
      </main>
    </Shell>
  );
}
