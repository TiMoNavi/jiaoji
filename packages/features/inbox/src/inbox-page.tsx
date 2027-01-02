"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Inbox, RefreshCw, UsersRound, Send, LockKeyhole } from "lucide-react";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { errorText } from "@jiaoji/api-client";
import { ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import type {
  ContactActions,
  RequestItem,
  InboxData,
  ContactDecision,
} from "@jiaoji/web-kit/contacts";
import "./inbox.css";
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
const time = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function person(item: RequestItem) {
  return {
    name: item.requesterName ?? item.targetName ?? "交集成员",
    handle: item.requesterHandle ?? item.targetHandle,
  };
}

function useInboxData(actions: ContactActions) {
  const [data, setData] = useState<InboxData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<RequestItem | null>(null);
  const [tab, setTab] = useState<keyof InboxData>("incoming");
  async function load(signal?: AbortSignal) {
    setBusy(true);
    setError("");
    try {
      const next = await actions.list(signal);
      if (!signal?.aborted) setData(next);
    } catch (e) {
      if (!signal?.aborted) setError(errorText(e));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const c = new AbortController();
    void load(c.signal);
    return () => c.abort();
  }, []);
  return { data, error, setError, busy, setBusy, load, profile, setProfile, tab, setTab };
}

function useInbox(actions: ContactActions) {
  const state = useInboxData(actions);
  const { data, busy, setBusy, setError, load, setProfile, tab } = state;
  async function decide(id: string, decision: ContactDecision) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await actions.decide(id, decision);
      setProfile(null);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const requests = data
    ? tab === "contacts"
      ? [...data.incoming, ...data.outgoing].filter((i) => i.status === "accepted")
      : [...data[tab]]
    : [];
  if (tab === "incoming")
    requests.sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
  const contacts = new Map(data?.contacts.map((c) => [c.grant_id, c]));
  const pending = data?.incoming.filter((i) => i.status === "pending").length ?? 0;
  return { ...state, requests, contacts, pending, decide, Channels: actions.Channels };
}
type InboxState = ReturnType<typeof useInbox>;

function decisionButtons({ busy, decide }: InboxState) {
  return (id: string) => (
    <div className="mail-buttons">
      <button className="mail-quiet" disabled={busy} onClick={() => void decide(id, "ignored")}>
        先不认识
      </button>
      <button className="mail-primary" disabled={busy} onClick={() => void decide(id, "accepted")}>
        <Check size={17} />
        同意并交换联系方式
      </button>
    </div>
  );
}

function InboxNav({ state }: { state: InboxState }) {
  const { busy, load, tab, setTab, pending, error, profile, data, requests } = state;
  return (
    <>
      <header className="mail-title">
        <h1>收件箱</h1>
        <button
          aria-label="刷新收件箱"
          title="刷新收件箱"
          disabled={busy}
          onClick={() => void load()}
        >
          <RefreshCw size={17} />
        </button>
      </header>
      <nav className="mail-tabs" aria-label="介绍请求">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
            <Icon size={17} />
            {label}
            {key === "incoming" && pending > 0 && <b>{pending}</b>}
          </button>
        ))}
      </nav>
      {error && !profile && <p role="alert">{error}</p>}
      {!data && busy && <p role="status">正在加载收件箱…</p>}
      {data && requests.length === 0 && (
        <div className="mail-empty">
          <Inbox size={34} />
          {tabs.find((t) => t.key === tab)?.empty}
        </div>
      )}
    </>
  );
}

function RequestRow({ item, state }: { item: RequestItem; state: InboxState }) {
  const { contacts, tab, setProfile, Channels } = state;
  const decisions = decisionButtons(state);
  const { name, handle } = person(item);
  const contact = contacts.get(item.id);
  const actionable = tab === "incoming" && item.status === "pending";
  return (
    <article key={item.id} className="mail-card">
      <header>
        <span className="mail-face">
          {item.avatar_url ? <img src={item.avatar_url} alt="" /> : [...name].at(-1)}
        </span>
        <div className="mail-who">
          <h2>{name}</h2>
          <time dateTime={item.createdAt}>{time.format(new Date(item.createdAt))}</time>
        </div>
        {handle && (
          <button className="mail-link" onClick={() => setProfile(item)}>
            查看画像 <ArrowUpRight size={15} />
          </button>
        )}
      </header>
      {tab !== "contacts" && item.message && <p className="mail-note">{item.message}</p>}
      {actionable ? (
        <footer>
          <small>
            <LockKeyhole size={14} />
            仅交换双方授权的联系方式
          </small>
          {decisions(item.id)}
        </footer>
      ) : contact ? (
        <Channels contact={contact} />
      ) : (
        <small>{item.status === "ignored" ? "已忽略 · 对方不会收到通知" : "已发送"}</small>
      )}
    </article>
  );
}
export function InboxContent({ contacts }: { contacts: ContactActions }) {
  const state = useInbox(contacts);
  const { requests, profile, setProfile, tab, error } = state;
  const decisions = decisionButtons(state);
  return (
    <Shell current="inbox">
      <main className="mail-page">
        <div className="mail-frame">
          <InboxNav state={state} />
          {requests.map((item) => (
            <RequestRow key={item.id} item={item} state={state} />
          ))}
        </div>
      </main>
      {profile && (
        <ProfileOverlay
          {...person(profile)}
          onClose={() => setProfile(null)}
          actions={
            tab === "incoming" &&
            profile.status === "pending" && (
              <>
                {error && <span role="alert">{error}</span>}
                {decisions(profile.id)}
              </>
            )
          }
        />
      )}
    </Shell>
  );
}
