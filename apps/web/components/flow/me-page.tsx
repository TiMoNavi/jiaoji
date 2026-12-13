"use client";

import type { ContactAudience, ContactChannel, ContactInput, ContactKind, MyEvents, MyHome } from "@jiaoji/schema";
import { checkContactValue } from "@jiaoji/schema";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { goLogin, logout } from "@/lib/session";
import { AUDIENCE_NAME, AUDIENCE_ORDER, CONTACT_KIND_NAME, accountChanged, avatarUrl, contactsApi, squareJpeg, uploadAvatar, useMyHome } from "@/lib/me";
import { api, errorText } from "@/src/modules/event/api";
import { CopyButton } from "@/src/modules/event/copy-button";
import "@/src/modules/event/event.css";
import "@/src/modules/event/app.css";
import { Button } from "@/components/aui/button-clean";
import { TextField } from "@/components/aui/text-field-clean";
import { TextArea } from "@/components/aui/text-area-clean";
import { Select } from "@/components/aui/select-clean";
import { SegmentedControl } from "@/components/aui/segmented-control-clean";
import { Badge } from "@/components/aui/badge-clean";
import { Switch } from "@/components/aui/switch-clean";
import { EmptyState } from "@/components/aui/empty-state-clean";
import { Loading, Skeleton } from "@/components/aui/skeleton-clean";
import { Face, Shell } from "./shell";
import { ProfileView } from "./profile-view";
import { profileProgress, type ProfileData } from "./profile-data";
import { hideContacts, loadIntro } from "./store";

const PROVIDER_NAME: Record<string, string> = { phone: "手机号", email: "邮箱", wechat_mp: "微信", wechat_open: "微信", github: "GitHub", logto: "账号密码" };
const day = (iso: string) => new Date(iso).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });

type Tab = "profile" | "contacts" | "account";
const TABS: { id: Tab; name: string }[] = [
  { id: "profile", name: "我的画像" },
  { id: "contacts", name: "联系方式" },
  { id: "account", name: "账号设置" },
];

/* ---------- 画像草稿（身份、标签…）。名字、头像、联系方式不在里面，每次现读 ---------- */

type Draft = { role: string; tags: string; opening: string; storyTitle: string; storyText: string; offers: string[]; seeking: string; life: string };
const draftKey = (id: string) => `jiaoji-profile-draft:${id}`;

function emptyDraft(): Draft {
  const intro = loadIntro();
  return { role: intro.role, tags: [...intro.skills, ...intro.interests].join("、"), opening: "", storyTitle: "", storyText: "", offers: ["", "", ""], seeking: "", life: "" };
}

/** 发布到服务器的内容：手机号、邮箱、微信号会先换成占位符 */
function payloadOf(draft: Draft) {
  const clean = (text: string) => hideContacts(text.trim());
  return {
    role: clean(draft.role),
    tags: draft.tags.split(/[、,，\s]+/).map(clean).filter(Boolean).slice(0, 8),
    opening: clean(draft.opening),
    story: draft.storyTitle.trim() ? { title: clean(draft.storyTitle), text: clean(draft.storyText) } : undefined,
    offers: draft.offers.map(clean).filter(Boolean).slice(0, 3),
    seeking: clean(draft.seeking),
    life: clean(draft.life),
  };
}

/** 画像的编辑、预览和发布。先用本机没发布的草稿，其次服务器上发布过的，最后用进场时填的。 */
function useProfileStudio(home: MyHome | null, contacts: ContactChannel[]) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [published, setPublished] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [onSave, setOnSave] = useState<((home: MyHome) => void) | null>(null);
  const id = home?.id;

  useEffect(() => {
    if (!id) return;
    let alive = true;
    api<{ profile: Record<string, unknown> | null }>("/me/profile").then(
      ({ profile }) => {
        if (!alive) return;
        setPublished(profile ? JSON.stringify(profile) : null);
        const saved = localStorage.getItem(draftKey(id));
        if (saved) return setDraft({ ...emptyDraft(), ...(JSON.parse(saved) as Partial<Draft>) });
        if (profile) {
          const p = profile as ReturnType<typeof payloadOf>;
          return setDraft({ role: p.role ?? "", tags: (p.tags ?? []).join("、"), opening: p.opening ?? "", storyTitle: p.story?.title ?? "", storyText: p.story?.text ?? "", offers: [...(p.offers ?? []), "", "", ""].slice(0, 3), seeking: p.seeking ?? "", life: p.life ?? "" });
        }
        setDraft(emptyDraft());
      },
      () => alive && setDraft(emptyDraft()),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const payload = useMemo(() => (draft ? payloadOf(draft) : null), [draft]);
  const dirty = payload !== null && JSON.stringify(payload) !== published;

  const data: ProfileData | null = useMemo(() => {
    if (!payload || !home) return null;
    return {
      id: "me",
      name: home.display_name,
      avatar: avatarUrl(home.handle, home.avatar_version),
      role: payload.role,
      tags: payload.tags,
      opening: payload.opening || undefined,
      story: payload.story,
      offers: payload.offers.length ? payload.offers : undefined,
      seeking: payload.seeking || undefined,
      life: payload.life || undefined,
      contacts: contacts.map((c) => ({ kind: c.kind, label: c.label, value: c.value, audience: c.audience })),
    };
  }, [payload, home, contacts]);

  function update(change: Partial<Draft>) {
    setNotice("");
    setDraft((current) => {
      const next = { ...(current ?? emptyDraft()), ...change };
      if (id) localStorage.setItem(draftKey(id), JSON.stringify(next));
      return next;
    });
  }

  async function publish() {
    if (!payload) return;
    setBusy(true);
    setNotice("");
    try {
      const fresh = await api<MyHome>("/me/profile", "PUT", { data: payload });
      setPublished(JSON.stringify(payload));
      setNotice("已发布，别人打开你的主页链接就能看到");
      onSave?.(fresh);
    } catch (failure) {
      setNotice(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  async function unpublish() {
    setBusy(true);
    try {
      const fresh = await api<MyHome>("/me/profile", "DELETE");
      setPublished(null);
      setNotice("已取消发布，别人看不到你的画像了");
      onSave?.(fresh);
    } catch (failure) {
      setNotice(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { draft, data, dirty, busy, notice, update, publish, unpublish, bind: setOnSave };
}

/* ---------- 页面 ---------- */

export function MyHomePage() {
  const { home, setHome, error } = useMyHome();
  const [contacts, setContacts] = useState<ContactChannel[] | null>(null);
  const [eventCount, setEventCount] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("profile");
  const [identity, setIdentity] = useState(false);
  const studio = useProfileStudio(home, contacts ?? []);
  const { bind } = studio;

  useEffect(() => {
    contactsApi.list().then(setContacts, () => setContacts([]));
    api<MyEvents>("/events").then(
      (events) => setEventCount([...events.organized, ...events.joined].filter((e) => e.status === "published").length),
      () => setEventCount(null),
    );
    const hash = window.location.hash.slice(1);
    if (hash === "contacts" || hash === "account") setTab(hash);
  }, []);
  useEffect(() => bind(() => setHome), [bind, setHome]);
  useEffect(() => {
    if (error?.code === "unauthorized") goLogin("/me");
  }, [error]);

  const minor = home ? home.age_band !== "adult" : false;
  const percent = studio.data ? profileProgress(studio.data) : 0;
  const pick = (next: Tab) => {
    setTab(next);
    history.replaceState(null, "", next === "profile" ? "/me" : `/me#${next}`);
  };

  return (
    <Shell current="me" panelTitle="">
      <div className="tp-page ev ap">
        {!home ? (
          <main className="mp">
            <Loading label="正在加载个人主页" className="mp-loading">
              <Skeleton height={168} radius={28} />
              <Skeleton width="40%" height={22} />
              <Skeleton width="70%" height={14} />
            </Loading>
            {error && error.code !== "unauthorized" && <p role="alert" className="ev-error" style={{ padding: 20 }}>{error.message}</p>}
          </main>
        ) : (
          <main className="mp">
            <Hero home={home} role={studio.data?.role ?? ""} tags={studio.data?.tags ?? []} percent={percent} contactCount={contacts?.length ?? 0} eventCount={eventCount} onEdit={() => setIdentity(true)} />

            <div className="mp-tabs">
              <SegmentedControl
                kind="tabs"
                variant="underline"
                aria-label="个人主页"
                value={tab}
                onChange={pick}
                options={[
                  { value: "profile", label: "我的画像" },
                  { value: "contacts", label: "联系方式", count: contacts?.length || undefined },
                  { value: "account", label: "账号设置" },
                ]}
              />
            </div>

            {tab === "profile" && <ProfileTab home={home} studio={studio} />}
            {tab === "contacts" && <ContactsTab items={contacts ?? []} loading={contacts === null} minor={minor} onChange={setContacts} />}
            {tab === "account" && <AccountTab home={home} onEdit={() => setIdentity(true)} />}

            <IdentityDialog open={identity} home={home} onClose={() => setIdentity(false)} onChange={setHome} />
          </main>
        )}
      </div>
    </Shell>
  );
}

/* ---------- 顶部：封面、头像、名字、操作、数字 ---------- */

function Hero({ home, role, tags, percent, contactCount, eventCount, onEdit }: { home: MyHome; role: string; tags: string[]; percent: number; contactCount: number; eventCount: number | null; onEdit: () => void }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const shareUrl = home.share_path && origin ? `${origin}${home.share_path}` : "";
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      window.prompt("长按复制主页链接", shareUrl);
    }
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <header className="mp-hero">
      <div className="mp-cover" aria-hidden="true">
        <i className="mp-orb mp-orb-1" />
        <i className="mp-orb mp-orb-2" />
        <i className="mp-orb mp-orb-3" />
      </div>
      <div className="mp-hero-body">
        <button type="button" className="mp-avatar" onClick={onEdit} aria-label="修改头像和昵称">
          <span className="mp-avatar-img">
            <Face name={home.display_name} handle={home.handle} size={112} />
          </span>
          <span className="mp-avatar-badge" aria-hidden="true">✎</span>
        </button>

        <div className="mp-who">
          <h1>
            {home.display_name}
            <Badge tone={home.profile_published_at ? "success" : "neutral"} dot size="md">{home.profile_published_at ? "主页已发布" : "主页未发布"}</Badge>
          </h1>
          <p className="mp-role">{role || "还没写身份，在下面的画像里补一句"}</p>
          {home.handle && <p className="mp-handle">交集主页 · /p/{home.handle}</p>}
          {tags.length > 0 && (
            <p className="mp-tags">
              {tags.slice(0, 5).map((tag) => (
                <Badge key={tag} tone="purple" size="md">{tag}</Badge>
              ))}
            </p>
          )}
        </div>

        <div className="mp-actions">
          <Button size="lg" onClick={onEdit}>编辑资料</Button>
          {shareUrl && <Button size="lg" variant="secondary" onClick={() => void copy()}>{copied ? "已复制" : "复制主页链接"}</Button>}
          {shareUrl && canShare && (
            <Button size="lg" variant="secondary" onClick={() => void navigator.share({ title: `${home.display_name} 的主页`, url: shareUrl }).catch(() => null)}>
              分享
            </Button>
          )}
        </div>
      </div>

      <dl className="mp-stats">
        <div><dd>{eventCount ?? "—"}</dd><dt>参加的活动</dt></div>
        <div><dd>{percent}%</dd><dt>画像完成度</dt></div>
        <div><dd>{contactCount}</dd><dt>联系方式</dt></div>
      </dl>
    </header>
  );
}

/* ---------- 修改头像、昵称、主页地址（手机上从底部升起，电脑上居中）---------- */

function IdentityDialog({ open, home, onClose, onChange }: { open: boolean; home: MyHome; onClose: () => void; onChange: (home: MyHome) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(home.display_name);
  const [handle, setHandle] = useState(home.handle ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setName(home.display_name);
      setHandle(home.handle ?? "");
      setError("");
      el.showModal();
    }
    if (!open && el.open) el.close();
    // 只在开关变化时同步，输入中途不覆盖
    // eslint-disable-next-line
  }, [open]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      onChange(await uploadAvatar(await squareJpeg(file)));
      accountChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }
  async function removeAvatar() {
    setBusy(true);
    setError("");
    try {
      onChange(await api<MyHome>("/me/avatar", "DELETE"));
      accountChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const nextName = name.trim();
      const nextHandle = handle.trim().toLowerCase();
      if (nextName && nextName !== home.display_name) onChange(await api<MyHome>("/me", "PATCH", { display_name: nextName }));
      if (nextHandle && nextHandle !== home.handle) {
        await api("/account/handle", "PATCH", { handle: nextHandle });
        onChange(await api<MyHome>("/me"));
      }
      accountChanged();
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="mp-dialog ui-as" aria-labelledby="mp-identity-title" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <form onSubmit={save}>
        <header>
          <h3 id="mp-identity-title">编辑资料</h3>
          <button type="button" className="mp-x" onClick={onClose} aria-label="关闭">✕</button>
        </header>

        <div className="mp-dialog-avatar">
          <span className="mp-avatar-img"><Face name={home.display_name} handle={home.handle} size={84} /></span>
          <div>
            <Button variant="secondary" onClick={() => picker.current?.click()} loading={busy}>更换头像</Button>
            {home.has_avatar && <Button variant="ghost" onClick={removeAvatar} disabled={busy}>移除</Button>}
            <small>支持 JPG、PNG、WebP，会自动裁成正方形</small>
          </div>
          <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void choose(e.target.files?.[0])} />
        </div>

        <TextField label="昵称" value={name} onChange={(e) => setName(e.target.value)} maxLength={16} counter required />
        <TextField label="主页地址" prefix={<bdi dir="ltr">/p/</bdi>} value={handle} onChange={(e) => setHandle(e.target.value.toLowerCase())} maxLength={24} hint="3 到 24 位小写字母、数字和减号。30 天内只能改一次，旧地址会自动跳转到新的。" />
        {error && <p role="alert" className="ev-error">{error}</p>}
        <footer>
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button type="submit" loading={busy} disabled={!name.trim()}>保存</Button>
        </footer>
      </form>
    </dialog>
  );
}

/* ---------- 标签页一：画像（左边是海报位，右边是发布状态和编辑）---------- */

function ProfileTab({ home, studio }: { home: MyHome; studio: ReturnType<typeof useProfileStudio> }) {
  const { draft, data, dirty, busy, notice } = studio;
  const [editing, setEditing] = useState(false);
  const published = home.profile_published_at !== null;

  return (
    <section className="mp-profile">
      <div className="mp-poster-col">
        <div className="mp-poster" aria-label="我的画像海报">
          {data ? <ProfileView data={data} /> : <Loading label="正在加载画像" className="mp-loading"><Skeleton height={320} radius={24} /></Loading>}
        </div>
      </div>

      <div className="mp-side-col">
        <section className="mp-card mp-status">
          <div className="mp-row">
            <span className="mp-label">
              <b>公开我的画像</b>
              <small>{published ? `${day(home.profile_published_at!)}发布${dirty ? "，有改动还没更新" : ""}` : "发布后，别人打开你的主页链接才看得到"}</small>
            </span>
            <Switch
              aria-label="公开我的画像"
              checked={published}
              disabled={busy || (!published && !data)}
              onChange={(e) => void (e.target.checked ? studio.publish() : studio.unpublish())}
            />
          </div>
          {published && dirty && (
            <div className="mp-row mp-row-flat">
              <span className="mp-label"><small>你改了文字，别人看到的还是上次发布的</small></span>
              <Button size="sm" onClick={() => void studio.publish()} loading={busy}>更新发布</Button>
            </div>
          )}
          {notice && <p role="status" className="mp-note-ok">{notice}</p>}
        </section>

        <Button className="mp-edit-toggle" variant="secondary" onClick={() => setEditing((v) => !v)}>{editing ? "收起编辑" : "编辑画像文字"}</Button>
        <div className="mp-editor" data-open={editing}>{draft && <DraftForm draft={draft} onChange={studio.update} />}</div>
        <p className="mp-foot">名字、头像、联系方式在上面改，这里会马上跟着变。之后 AI 访谈生成的画像海报，也会放在左边这个位置。</p>
      </div>
    </section>
  );
}

function DraftForm({ draft, onChange }: { draft: Draft; onChange: (change: Partial<Draft>) => void }) {
  return (
    <>
      <header className="mp-head"><h2>画像文字</h2><p>别人在你的主页上看到的就是这些。</p></header>
      <section className="mp-card mp-form">
        <TextField label="身份" value={draft.role} onChange={(e) => onChange({ role: e.target.value })} maxLength={30} placeholder="例如：产品经理 / 在校学生" counter />
        <TextField label="标签" value={draft.tags} onChange={(e) => onChange({ tags: e.target.value })} placeholder="用户访谈、原型设计、徒步" hint="用顿号或逗号隔开，最多 8 个" />
        <TextArea label="一句话介绍自己" value={draft.opening} onChange={(e) => onChange({ opening: e.target.value })} maxLength={120} counter minRows={2} />
      </section>
      <header className="mp-head"><h2>做过的事</h2><p>写你自己具体做了什么，别把团队成果写成个人的。</p></header>
      <section className="mp-card mp-form">
        <TextField label="标题" value={draft.storyTitle} onChange={(e) => onChange({ storyTitle: e.target.value })} maxLength={40} />
        <TextArea label="你做了什么" value={draft.storyText} onChange={(e) => onChange({ storyText: e.target.value })} maxLength={300} counter minRows={3} />
      </section>
      <header className="mp-head"><h2>能给，也想找</h2><p>推荐谁、不推荐谁，主要看这几条。</p></header>
      <section className="mp-card mp-form">
        {draft.offers.map((offer, i) => (
          <TextField key={i} label={i === 0 ? "我能帮上忙（最多 3 条）" : undefined} aria-label={`能帮上忙 ${i + 1}`} value={offer} maxLength={40} onChange={(e) => onChange({ offers: draft.offers.map((o, j) => (j === i ? e.target.value : o)) })} />
        ))}
        <TextField label="想认识什么样的人" value={draft.seeking} onChange={(e) => onChange({ seeking: e.target.value })} maxLength={80} />
        <TextArea label="工作之外" value={draft.life} onChange={(e) => onChange({ life: e.target.value })} maxLength={120} counter minRows={2} />
      </section>
      <p className="mp-foot">不要在这里写手机号、邮箱、微信号，写了会被换成占位符。联系方式请放在“联系方式”里。</p>
    </>
  );
}

/* ---------- 标签页二：联系方式 ---------- */

function ContactsTab({ items, loading, minor, onChange }: { items: ContactChannel[]; loading: boolean; minor: boolean; onChange: (items: ContactChannel[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const audiences = AUDIENCE_ORDER.filter((a) => !(minor && a === "public"));
  const options = audiences.map((a) => ({ value: a, label: `${AUDIENCE_NAME[a]}可见` }));

  async function remove(item: ContactChannel) {
    setError("");
    try {
      await contactsApi.remove(item.id);
      onChange(items.filter((x) => x.id !== item.id));
    } catch (failure) {
      setError(errorText(failure));
    }
  }
  async function setAudience(item: ContactChannel, audience: ContactAudience) {
    setError("");
    try {
      const { id: _id, ...input } = { ...item, audience };
      const saved = await contactsApi.update(item.id, input);
      onChange(items.map((x) => (x.id === item.id ? saved : x)));
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <section className="mp-page">
      <header className="mp-head mp-head-row">
        <div><h2>联系方式</h2><p>AI 看不到你的联系方式，也不会写进画像或推荐理由。每一条你自己决定谁能看到。</p></div>
        {!adding && items.length < 6 && <Button onClick={() => setAdding(true)}>添加</Button>}
      </header>
      {error && <p role="alert" className="ev-error">{error}</p>}
      {adding && <AddContact audiences={audiences} onCancel={() => setAdding(false)} onAdded={(saved) => { onChange([...items, saved]); setAdding(false); }} />}
      {loading ? (
        <Loading label="正在加载联系方式" className="mp-card"><Skeleton height={60} radius={12} /></Loading>
      ) : items.length === 0 && !adding ? (
        <EmptyState title="还没有留联系方式" text="聊得来的人想找你时，你同意了才会给 TA。现在也可以先留一个，设成“同一场活动的人可见”。" action={<Button onClick={() => setAdding(true)}>添加联系方式</Button>} />
      ) : (
        <ul className="mp-card mp-contacts">
          {items.map((item) => (
            <li key={item.id} className="mp-row">
              <span className="mp-kind" data-kind={item.kind} aria-hidden="true">{item.kind === "email" ? "@" : item.kind === "phone" ? "☎" : "微"}</span>
              <span className="mp-label">
                <small>{CONTACT_KIND_NAME[item.kind]}{item.label && ` · ${item.label}`}</small>
                <b>{item.value}</b>
              </span>
              <span className="mp-control">
                <Select className="mp-select" aria-label="谁能看到" size="sm" value={item.audience} options={options} onChange={(v) => void setAudience(item, v as ContactAudience)} />
                <Button size="sm" variant="ghost" onClick={() => void remove(item)}>删除</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AddContact({ audiences, onAdded, onCancel }: { audiences: ContactAudience[]; onAdded: (item: ContactChannel) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<ContactKind>("wechat_id");
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [audience, setAudience] = useState<ContactAudience>(audiences.includes("connected") ? "connected" : audiences[0]!);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: ContactInput = { kind, value: value.trim(), label: label.trim(), audience };
    const problem = checkContactValue(kind, input.value);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      onAdded(await contactsApi.add(input));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mp-card mp-form mp-add" onSubmit={submit}>
      <Select label="类型" value={kind} options={(Object.keys(CONTACT_KIND_NAME) as ContactKind[]).map((k) => ({ value: k, label: CONTACT_KIND_NAME[k] }))} onChange={(v) => setKind(v as ContactKind)} />
      <TextField label="联系方式" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === "email" ? "name@example.com" : kind === "phone" ? "手机号" : "微信号"} maxLength={80} autoFocus />
      <TextField label="备注" optional value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例如：工作微信" maxLength={20} />
      <Select label="谁能看到" value={audience} options={audiences.map((a) => ({ value: a, label: `${AUDIENCE_NAME[a]}可见` }))} onChange={(v) => setAudience(v as ContactAudience)} />
      {error && <p role="alert" className="ev-error mp-span">{error}</p>}
      <div className="mp-add-actions mp-span">
        <Button variant="secondary" onClick={onCancel}>取消</Button>
        <Button type="submit" loading={busy} disabled={!value.trim()}>添加</Button>
      </div>
    </form>
  );
}

/* ---------- 标签页三：账号设置（行式卡片，同 AffectUI 的 Settings / Profile）---------- */

function AccountTab({ home, onEdit }: { home: MyHome; onEdit: () => void }) {
  const band = home.age_band === "adult" ? "成年用户" : home.age_band === "14to17" ? "14–17 周岁，主页和联系方式只对同一场活动的人开放" : "未知";
  return (
    <section className="mp-page">
      <header className="mp-head"><h2>账号设置</h2><p>手机号、微信等登录凭证只用来确认是你本人，不会显示在任何页面上。</p></header>
      <section className="mp-card">
        <div className="mp-row"><span className="mp-label"><b>头像</b><small>JPG、PNG 或 WebP</small></span><span className="mp-control"><span className="mp-mini"><Face name={home.display_name} handle={home.handle} size={36} /></span><Button size="sm" variant="secondary" onClick={onEdit}>更换</Button></span></div>
        <div className="mp-row"><span className="mp-label"><b>昵称</b></span><span className="mp-control"><span className="mp-value">{home.display_name}</span><Button size="sm" variant="secondary" onClick={onEdit}>修改</Button></span></div>
        <div className="mp-row"><span className="mp-label"><b>主页地址</b><small>30 天内只能改一次</small></span><span className="mp-control"><span className="mp-value">{home.share_path ?? "—"}</span><Button size="sm" variant="secondary" onClick={onEdit}>修改</Button></span></div>
      </section>
      <header className="mp-head"><h2>登录与身份</h2></header>
      <section className="mp-card">
        <div className="mp-row"><span className="mp-label"><b>登录方式</b></span><span className="mp-value">{home.providers.length ? home.providers.map((p) => PROVIDER_NAME[p] ?? p).join("、") : "—"}</span></div>
        <div className="mp-row"><span className="mp-label"><b>年龄段</b></span><span className="mp-value">{band}</span></div>
        <div className="mp-row"><span className="mp-label"><b>加入时间</b></span><span className="mp-value">{day(home.created_at)}</span></div>
      </section>
      <section className="mp-card mp-alone">
        <div className="mp-row"><span className="mp-label"><b>退出登录</b><small>退出后需要重新登录才能看到你的活动和画像</small></span><Button size="sm" variant="destructive" onClick={() => void logout()}>退出登录</Button></div>
      </section>
    </section>
  );
}
