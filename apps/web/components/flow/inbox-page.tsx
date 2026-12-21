"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Inbox, RefreshCw, UsersRound, Send, LockKeyhole } from "lucide-react";
import { Shell } from "./shell";
import { api, errorText } from "@/src/modules/event/api";
import { CopyButton } from "@/src/modules/event/copy-button";
import { ProfileOverlay } from "./profile-overlay";
import "./inbox.css";

type RequestItem = {
  id: string;
  requesterName?: string;
  requesterHandle?: string | null;
  targetName?: string;
  targetHandle?: string | null;
  message: string | null;
  status: string;
  createdAt: string;
  avatar_url: string | null;
};
type Contact = {
  grant_id: string;
  name: string;
  channels: { kind: string; label: string; value: string }[];
};
type InboxData = { incoming: RequestItem[]; outgoing: RequestItem[]; contacts: Contact[] };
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
const kindName: Record<string, string> = { wechat_id: "微信号", phone: "手机号", email: "邮箱" };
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

export function InboxPage() {
  const [data, setData] = useState<InboxData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<RequestItem | null>(null);
  const [tab, setTab] = useState<keyof InboxData>("incoming");
  async function load(signal?: AbortSignal) {
    setBusy(true);
    setError("");
    try {
      const next = await api<InboxData>("/contacts/inbox", "GET", undefined, signal);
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
  async function decide(id: string, decision: "accepted" | "ignored") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/contacts/requests/${id}`, "PATCH", { decision });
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
  const decisions = (id: string) => (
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
  return (
    <Shell current="inbox">
      <main className="mail-page">
        <div className="mail-frame">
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
          {requests.map((item) => {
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
                  <div className="mail-channels">
                    <strong>
                      <Check size={15} />
                      已连接
                    </strong>
                    {contact.channels.length === 0 && <span>对方暂未设置可交换的联系方式</span>}
                    {contact.channels.map((c, i) => (
                      <div key={i}>
                        <span>{c.label || kindName[c.kind] || c.kind}</span>
                        <b>{c.value}</b>
                        <CopyButton value={c.value} className="mail-link" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <small>
                    {item.status === "ignored" ? "已忽略 · 对方不会收到通知" : "已发送"}
                  </small>
                )}
              </article>
            );
          })}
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
