import { MAX_CONTACTS, type ContactAudience, type ContactChannel } from "@jiaoji/schema";
import { useState } from "react";
import { CONTACT_AUDIENCE_OPTIONS, CONTACT_KIND_NAME, contactsApi } from "@jiaoji/web-kit/lib/me";
import { errorText } from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { Select } from "@jiaoji/web-kit/components/aui/select-clean";
import { EmptyState } from "@jiaoji/web-kit/components/aui/empty-state-clean";
import { Loading, Skeleton } from "@jiaoji/web-kit/components/aui/skeleton-clean";
import { AddContact, saveTextContact } from "./add-contact";
import { ContactQrs } from "./contact-qrs";
import type { useChannels } from "./channels";
import "./contacts.css";

type ContactsProps = ReturnType<typeof useChannels>;
type ContactList = ReturnType<typeof useContactList>;

function useEditor() {
  const [form, setForm] = useState<ContactChannel | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function edit(next: typeof form) {
    setForm(next);
    setError("");
    setNotice("");
  }

  return { form, notice, error, busy, edit, setNotice, setBusy, setError };
}
function useContactList(props: ContactsProps) {
  const { owner, items, onChange } = props;
  const { form, notice, error, busy, edit, setNotice, setBusy, setError } = useEditor();
  function save(item: ContactChannel) {
    const updated = items.some((entry) => entry.id === item.id);
    onChange(
      updated ? items.map((entry) => (entry.id === item.id ? item : entry)) : [...items, item],
    );
    edit(null);
    setNotice(updated ? "已更新联系方式" : "已添加联系方式");
  }
  async function change(item: ContactChannel, audience?: ContactAudience) {
    if (!owner || busy || audience === item.audience) return;
    if (audience === "public") return edit({ ...item, audience });
    if (!audience && !window.confirm("确定删除这条联系方式吗？其他人将不能再从交集查看它。"))
      return;
    edit(null);
    setBusy(true);
    try {
      const { id, kind, label, value } = item;
      if (audience) save(await saveTextContact(owner, { kind, label, value, audience }, id));
      else {
        await owner.write(AbortSignal.timeout(15_000), (signal) => contactsApi.remove(id, signal));
        onChange(items.filter((entry) => entry.id !== id));
        setNotice("已删除联系方式");
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { ...props, form, edit, save, busy, change, notice, mutationError: error };
}

function ContactRow({ item, list }: { item: ContactChannel; list: ContactList }) {
  const { change, busy, edit } = list;
  return (
    <li className="mp-row">
      <span className="mp-kind" data-kind={item.kind} aria-hidden="true">
        {item.kind === "email" ? "@" : item.kind === "phone" ? "☎" : "微"}
      </span>
      <span className="mp-label">
        <small>
          {CONTACT_KIND_NAME[item.kind]}
          {item.label && ` · ${item.label}`}
        </small>
        <b>{item.value}</b>
      </span>
      <span className="mp-control">
        <Select
          className="mp-select"
          aria-label={"谁能看到" + (item.label || CONTACT_KIND_NAME[item.kind])}
          size="sm"
          value={item.audience}
          disabled={busy}
          options={CONTACT_AUDIENCE_OPTIONS}
          onChange={(v) => void change(item, v as ContactAudience)}
        />
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => edit(item)}>
          编辑
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change(item)}>
          删除
        </Button>
      </span>
    </li>
  );
}

function ContactRetry({ list }: { list: ContactList }) {
  const { error, mutationError, retry, edit } = list;
  return (
    <p role="alert" className="ev-error">
      {error || mutationError}{" "}
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          edit(null);
          retry();
        }}
      >
        重新读取联系方式
      </Button>
    </p>
  );
}

function ContactRows({ list }: { list: ContactList }) {
  const { items, loading, form, edit, save, error, mutationError } = list;
  if (loading)
    return (
      <Loading label="正在加载联系方式" className="mp-card">
        <Skeleton height={60} radius={12} />
      </Loading>
    );
  if (error || mutationError) return <ContactRetry list={list} />;
  if (form && list.owner)
    return (
      <AddContact
        owner={list.owner}
        initial={form === "new" ? undefined : form}
        onAdded={save}
        onCancel={() => edit(null)}
      />
    );
  if (!items.length)
    return (
      <EmptyState
        title="还没有留文字联系方式"
        text="默认只有好友能看到。你也可以只留给自己，或让同场的人看到。"
        action={<Button onClick={() => edit("new")}>添加联系方式</Button>}
      />
    );
  return (
    <ul className="mp-card mp-contacts">
      {items.map((item) => (
        <ContactRow key={item.id} item={item} list={list} />
      ))}
    </ul>
  );
}

export function ContactsTab(props: ContactsProps) {
  const list = useContactList(props);
  const { form, items, edit, busy, notice, mutationError } = list;
  return (
    <section className="mp-page">
      <header className="mp-head mp-head-row">
        <div>
          <h2>联系方式</h2>
          <p>
            每一项都能单独选谁能看，改完马上生效。AI
            看不到这些内容。分享长图默认带上“只有我”以外的文字联系方式，发送前可以去掉。联系二维码不会放进长图。
          </p>
        </div>
        {!form && !mutationError && items.length > 0 && items.length < MAX_CONTACTS && (
          <Button disabled={busy} onClick={() => edit("new")}>
            添加
          </Button>
        )}
      </header>
      {notice && (
        <p role="status" className="mp-note-ok">
          {notice}
        </p>
      )}
      {props.owner && props.codes && (
        <ContactQrs owner={props.owner} settings={props.codes} onChange={props.onCodes} />
      )}
      <h3>文字</h3>
      <ContactRows list={list} />
    </section>
  );
}
