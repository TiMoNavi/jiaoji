import type { ContactAudience, ContactChannel } from "@jiaoji/schema";
import { useState } from "react";
import {
  AUDIENCE_NAME,
  AUDIENCE_ORDER,
  CONTACT_KIND_NAME,
  contactsApi,
} from "@jiaoji/web-kit/lib/me";
import { errorText } from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { Select } from "@jiaoji/web-kit/components/aui/select-clean";
import { EmptyState } from "@jiaoji/web-kit/components/aui/empty-state-clean";
import { Loading, Skeleton } from "@jiaoji/web-kit/components/aui/skeleton-clean";
import { AddContact } from "./add-contact";

type ContactsProps = {
  items: ContactChannel[];
  loading: boolean;
  minor: boolean;
  onChange: (items: ContactChannel[]) => void;
};
type ContactList = ReturnType<typeof useContactList>;

function useContactList({ items, loading, minor, onChange }: ContactsProps) {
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
  return {
    adding,
    setAdding,
    error,
    audiences,
    options,
    remove,
    setAudience,
    items,
    loading,
    onChange,
  };
}

function ContactRow({ item, list }: { item: ContactChannel; list: ContactList }) {
  const { options, setAudience, remove } = list;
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
          aria-label="谁能看到"
          size="sm"
          value={item.audience}
          options={options}
          onChange={(v) => void setAudience(item, v as ContactAudience)}
        />
        <Button size="sm" variant="ghost" onClick={() => void remove(item)}>
          删除
        </Button>
      </span>
    </li>
  );
}

function ContactRows({ list }: { list: ContactList }) {
  const { items, loading, adding, setAdding } = list;
  return loading ? (
    <Loading label="正在加载联系方式" className="mp-card">
      <Skeleton height={60} radius={12} />
    </Loading>
  ) : items.length === 0 && !adding ? (
    <EmptyState
      title="还没有留联系方式"
      text="聊得来的人想找你时，你同意了才会给 TA。现在也可以先留一个，设成“同一场活动的人可见”。"
      action={<Button onClick={() => setAdding(true)}>添加联系方式</Button>}
    />
  ) : (
    <ul className="mp-card mp-contacts">
      {items.map((item) => (
        <ContactRow key={item.id} item={item} list={list} />
      ))}
    </ul>
  );
}

export function ContactsTab(props: ContactsProps) {
  const list = useContactList(props);
  const { adding, items, setAdding, error, audiences, onChange } = list;
  return (
    <section className="mp-page">
      <header className="mp-head mp-head-row">
        <div>
          <h2>联系方式</h2>
          <p>AI 看不到你的联系方式，也不会写进画像或推荐理由。每一条你自己决定谁能看到。</p>
        </div>
        {!adding && items.length < 6 && <Button onClick={() => setAdding(true)}>添加</Button>}
      </header>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {adding && (
        <AddContact
          audiences={audiences}
          onCancel={() => setAdding(false)}
          onAdded={(saved) => {
            onChange([...items, saved]);
            setAdding(false);
          }}
        />
      )}
      <ContactRows list={list} />
    </section>
  );
}
