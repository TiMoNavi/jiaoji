"use client";
import { Inbox, RefreshCw, UsersRound, Send, ShieldCheck } from "lucide-react";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { useSession } from "@jiaoji/web-kit/lib/session";
import { readRoute, type Query, type ListScope } from "./route";
import { useMailbox, type Features, type Mailbox } from "./mailbox";
import { DecisionButtons, RequestCard } from "./request";
import "./inbox.css";
import "./details.css";

const tabs = [
  { label: "收到的", key: "incoming", icon: Inbox, empty: "还没有收到介绍请求" },
  { label: "发出的", key: "outgoing", icon: Send, empty: "还没有发出介绍请求" },
  {
    label: "已连接",
    key: "contacts",
    icon: UsersRound,
    empty: "同意介绍请求后，可以在这里查看联系方式",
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
      <nav className="mail-tabs" aria-label="介绍请求">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} aria-pressed={tab === key} onClick={() => choose(key)}>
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
      <strong>还有 {state.pending} 条介绍待处理</strong>
      <p>
        推荐暂时不会向别人展示你。处理到 4
        条或更少，就会解除这次暂停。你的免打扰和每日上限仍然有效。
      </p>
      {(state.scope.eventId || state.tab !== "incoming" || state.pinned) && (
        <a href="/inbox">查看全部待处理</a>
      )}
    </aside>
  );
}
function InboxStatus({ state }: { state: Mailbox }) {
  const { busy, data, rows, tab, error, notice, stale } = state;
  return (
    <>
      {busy && <p role="status">正在更新收件箱…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p role="status" className="mail-notice">
          {notice}
        </p>
      )}
      {data && stale && (
        <p role="alert">
          这条介绍已更新或失效。<a href="/inbox">查看全部收件箱</a>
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
          <strong>{titles.get(eventId) || "本场介绍"}</strong>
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

function MailboxView({ contacts, scope }: { contacts: Features; scope: ListScope }) {
  const state = useMailbox(contacts, scope);
  const { profile, setProfile } = state;
  return (
    <>
      <InboxNav state={state} />
      <Backlog state={state} />
      <section ref={state.list} className="mail-list" aria-label="介绍记录" aria-busy={state.busy}>
        <RequestList state={state} />
      </section>
      <aside className="mail-privacy">
        <ShieldCheck size={18} />
        <div>
          双方同意后，只交换各自授权的联系方式。<a href="/me#contacts">管理我的联系方式</a>
        </div>
      </aside>
      {profile && (
        <ProfileOverlay
          name={profile.name}
          handle={profile.handle}
          onClose={() => setProfile(null)}
          actions={profile.state === "pending" && <DecisionButtons row={profile} state={state} />}
        />
      )}
    </>
  );
}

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
