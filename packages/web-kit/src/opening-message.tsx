"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { RotateCw, X } from "lucide-react";
import { draftApplication } from "@jiaoji/api-client";
import { ApplicationSource, type ApplicationDraft, type PersonDetail } from "@jiaoji/schema";
import type { EventPeer, Friend } from "./contacts";
import { Cloud } from "./components/flow/cloud";
import { hideContacts } from "./components/flow/store";
import { CONTACT_KIND_NAME } from "./lib/me";
import "./opening-message.css";

type Props = {
  name: string;
  source?: EventPeer;
  busy: boolean;
  error?: string;
  supplement?: boolean;
  draft?: { value?: string; edit: (value: string) => void };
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

export function applicationReference(source?: EventPeer) {
  return ApplicationSource.safeParse({
    event_id: source?.eventId,
    target_id: source?.targetId,
    recommendation_id: source?.recommendationId,
  }).data;
}

function containsContact(value: string) {
  return hideContacts(value) !== value || /［.+?已隐藏］/u.test(value);
}

// 只有最近一次明确起草可写回编辑框。手写、关闭或换人时，即使网络忽略取消也不能覆盖。
export function draftRequests() {
  let current: AbortController | undefined;
  function cancel() {
    current?.abort();
    current = undefined;
  }
  async function start(
    source: EventPeer,
    variant: number,
    finish: (draft?: ApplicationDraft) => void,
  ) {
    cancel();
    const ref = applicationReference(source);
    if (!ref) return;
    const controller = (current = new AbortController());
    await Promise.resolve();
    if (controller.signal.aborted) return;
    try {
      const value = await draftApplication({ ...ref, variant }, controller.signal);
      if (controller.signal.aborted) return;
      finish([value.message, value.mine, value.theirs].some(containsContact) ? undefined : value);
    } catch {
      if (!controller.signal.aborted) finish();
    } finally {
      if (current === controller) current = undefined;
    }
  }
  return { start, cancel };
}

type Status = "loading" | "edited" | "failed" | ApplicationDraft;
function useDraft(props: Props) {
  const { source, draft, supplement, busy } = props;
  const enabled = !!applicationReference(source) && !supplement;
  const [queue] = useState(draftRequests);
  const [local, setLocal] = useState("");
  const [status, setStatus] = useState<Status>("edited");
  const version = useRef(0);
  const value = draft?.value ?? local;
  const update = draft?.edit ?? setLocal;
  function suggest() {
    if (!enabled || !source || busy || document.hidden) return;
    setStatus("loading");
    void queue.start(source, version.current++ % 101, (result) => {
      if (document.hidden) return;
      if (result) update(result.message);
      setStatus(result ?? "failed");
    });
  }
  const initial = useEffectEvent(() => {
    version.current = 0;
    if (draft?.value === undefined) suggest();
  });
  useEffect(() => {
    initial();
    return queue.cancel;
  }, [queue, source?.eventId, source?.recommendationId, source?.targetId, enabled]);
  useEffect(() => {
    if (busy) queue.cancel();
  }, [busy, queue]);
  function edit(note: string) {
    queue.cancel();
    setStatus("edited");
    update(note);
  }
  return { value, status, edit, suggest, enabled, cancel: queue.cancel };
}

function DraftStatus({ status }: { status: Status }) {
  const description =
    status === "loading"
      ? "AI 正在起草，你也可以直接写。"
      : status === "failed"
        ? "AI 暂时没写好，可以自己写，或换一种说法。"
        : status === "edited"
          ? "写下你在做什么，想和 TA 聊什么。"
          : "AI 写了一版，你可以直接修改。";
  return (
    <div className="jj-opening-ai" role="status">
      <Cloud className="jj-opening-cloud" />
      <span>{description}</span>
    </div>
  );
}

function DraftSources({ status }: { status: Status }) {
  if (typeof status === "string") return null;
  return (
    <details className="jj-opening-basis">
      <summary>参考了你和 TA 的两段原话</summary>
      <p>你写的「{status.mine}」</p>
      <p>TA 写的「{status.theirs}」</p>
    </details>
  );
}

type Editor = Pick<Props, "busy" | "supplement"> & {
  form: ReturnType<typeof useDraft>;
  close: () => void;
};
function EditorHeader({ name, form, busy, supplement, close }: Editor & { name: string }) {
  return (
    <>
      {" "}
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
        <DraftStatus status={form.status} />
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
      {form.enabled ? (
        <button
          className="jj-opening-variant"
          type="button"
          disabled={busy || form.status === "loading"}
          onClick={form.suggest}
        >
          <RotateCw size={16} />
          换一种说法
        </button>
      ) : (
        <button className="jj-opening-variant" type="button" disabled={busy} onClick={close}>
          先不发
        </button>
      )}
      <button className="jj-opening-send" type="button" disabled={busy || disabled} onClick={send}>
        {busy ? "正在发送…" : supplement ? "发送补充" : "发送申请"}
      </button>
    </div>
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
  function send() {
    if (!message || warning || busy || document.hidden) return;
    form.edit(message);
    onSend(message);
  }
  return (
    <section className="jj-opening">
      <EditorHeader name={name} form={form} busy={busy} supplement={supplement} close={close} />
      <textarea
        aria-label={supplement ? "补充留言" : "申请理由"}
        value={form.value}
        rows={4}
        maxLength={500}
        disabled={busy}
        placeholder={supplement ? "想再补充什么？" : "写一句你想认识 TA 的理由"}
        onChange={(event) => form.edit(event.target.value)}
      />
      <DraftSources status={form.status} />
      {(warning || error) && <p role="alert">{warning || error}</p>}
      <EditorActions
        form={form}
        busy={busy}
        supplement={supplement}
        close={close}
        send={send}
        disabled={!message || !!warning}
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
    const allowed = await verify().catch(() => false);
    if (!mounted.current || document.hidden) return;
    if (!allowed) return set("请重新打开");
    try {
      await navigator.clipboard.writeText(value);
      set("已复制");
    } catch {
      set("请长按复制");
    }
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
