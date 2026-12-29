"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw, X } from "lucide-react";
import type { PersonDetail } from "@jiaoji/schema";
import type { Friend } from "./contacts";
import { hideContacts } from "./components/flow/store";
import { CONTACT_KIND_NAME } from "./lib/me";
import { copyChannel } from "./opening-message.copy";
import { containsContact, useDraft, type DraftProps } from "./opening-message.topics";
import { DraftSources, TopicPicker } from "./opening-message.picker";
import "./opening-message.css";

export { applicationReference, draftRequests } from "./opening-message.topics";

type Props = DraftProps & {
  name: string;
  error?: string;
  onSend: (message: string) => void;
  onCancel: () => void;
};

function choices(topics: string[]) {
  const clean = topics
    .map((item) => item.trim())
    .filter(
      (topic) =>
        topic &&
        hideContacts(topic) === topic &&
        !/(?:https?:\/\/|www\.|［.+?已隐藏］|@|微信号|QQ号|小红书号)/iu.test(topic),
    );
  const short = clean.map((text) => {
    const chars = Array.from(text);
    return chars.length > 64 ? chars.slice(0, 63).join("") + "…" : text;
  });
  return [...new Set(short)].slice(0, 3);
}

// 只引述卡片上获准展示的项目和经历，推荐理由里可能有自己的需要。
export function openingTopics(detail: PersonDetail & { card?: { work: string[] } }) {
  return choices(detail.card?.work ?? []);
}

type Editor = Pick<Props, "busy" | "supplement"> & {
  form: ReturnType<typeof useDraft>;
  close: () => void;
};
function EditorHeader({ name, form, busy, supplement, close }: Editor & { name: string }) {
  return (
    <>
      <div className="jj-opening-title">
        <h2>{supplement ? "给" + name + "补一句" : "想认识" + name}</h2>
        <button
          className="jj-opening-back"
          type="button"
          disabled={busy}
          onClick={close}
          aria-label="关闭"
        >
          <X size={19} />
        </button>
      </div>
      {form.enabled ? (
        <TopicPicker form={form} busy={busy} />
      ) : (
        <p>
          {supplement
            ? "原来的申请理由会保留，只能补充一次。"
            : "说说你在做什么，为什么想认识 TA。"}
        </p>
      )}
    </>
  );
}

type Controls = Editor & { send: () => void; disabled: boolean };
function EditorActions({ form, busy, supplement, close, send, disabled }: Controls) {
  return (
    <div className="jj-opening-actions">
      {form.selected ? (
        <button
          className="jj-opening-variant"
          type="button"
          disabled={busy || form.status === "loading"}
          onClick={form.suggest}
        >
          <RotateCw size={16} />
          换一种说法
        </button>
      ) : !form.enabled ? (
        <button className="jj-opening-variant" type="button" disabled={busy} onClick={close}>
          先不发
        </button>
      ) : null}
      <button
        className="jj-opening-send"
        type="button"
        disabled={busy || disabled || form.checking}
        onClick={send}
      >
        {busy ? "正在发送…" : form.checking ? "正在核对…" : supplement ? "发送补充" : "发送申请"}
      </button>
    </div>
  );
}

function EditorField({ form, supplement, busy }: Omit<Editor, "close">) {
  return (
    <textarea
      aria-label={supplement ? "补充留言" : "申请理由"}
      value={form.value}
      rows={4}
      maxLength={500}
      disabled={busy}
      placeholder={supplement ? "想再补充什么？" : "也可以直接自己写"}
      onChange={(event) => form.edit(event.target.value)}
    />
  );
}

function Expired({ close }: { close: () => void }) {
  return (
    <section className="jj-opening">
      <p role="alert">登录账号已变化，请重新打开申请。</p>
      <button type="button" className="jj-opening-variant" onClick={close}>
        关闭
      </button>
    </section>
  );
}

function MessageEditor(props: Props) {
  const { name, busy, onSend, onCancel, error, supplement } = props;
  const form = useDraft(props);
  const message = form.value.trim();
  const warning = containsContact(message) ? "先别留下联系方式，等 TA 同意后再分享。" : "";
  function close() {
    form.cancel();
    onCancel();
  }
  if (form.expired) return <Expired close={close} />;
  async function send() {
    if (!message || warning || busy || form.status === "loading" || document.hidden) return;
    if (!(await form.verify())) return;
    onSend(message);
  }
  return (
    <section className="jj-opening">
      <EditorHeader name={name} form={form} busy={busy} supplement={supplement} close={close} />
      <EditorField form={form} busy={busy} supplement={supplement} />
      <DraftSources status={form.status} selected={form.selected} />
      {(warning || error) && <p role="alert">{warning || error}</p>}
      <EditorActions
        form={form}
        busy={busy}
        supplement={supplement}
        close={close}
        send={send}
        disabled={!message || !!warning || form.status === "loading"}
      />
    </section>
  );
}

export function OpeningMessage(props: Props) {
  const { source, name } = props;
  return (
    <MessageEditor
      key={[
        source?.eventId,
        source?.targetId,
        source?.recommendationId,
        source?.origin,
        name,
        !!props.supplement,
      ].join("/")}
      {...props}
    />
  );
}

export function Agreement() {
  return <small className="jj-agreement">同意后，双方能看到彼此愿意给好友看的联系方式。</small>;
}

type CopyProps = { value: string; verify: () => Promise<boolean> };
function VerifiedCopy({ value, verify }: CopyProps) {
  const [label, set] = useState("复制");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (label === "复制" || label === "核对中…") return;
    const timer = window.setTimeout(() => set("复制"), 2000);
    return () => window.clearTimeout(timer);
  }, [label]);
  async function copy() {
    set("核对中…");
    const active = () => mounted.current && !document.hidden;
    const result = await copyChannel(value, verify, active);
    if (active()) set(result);
  }
  return (
    <button type="button" onClick={copy} disabled={label === "核对中…"}>
      {label}
    </button>
  );
}

export function FriendChannels({
  friend,
  verify,
}: {
  friend: Friend;
  verify: CopyProps["verify"];
}) {
  if (!friend.channels.length)
    return <p className="jj-agreement">你们已是好友，TA 暂未设置好友可见的联系方式。</p>;
  return (
    <dl className="jj-friend-channels" aria-label="好友联系方式">
      {friend.channels.map(({ kind, label, value }, index) => (
        <div key={friend.id + index + value}>
          <dt>{label || CONTACT_KIND_NAME[kind]}</dt>
          <dd>{value}</dd>
          <dd>
            <VerifiedCopy value={value} verify={verify} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
