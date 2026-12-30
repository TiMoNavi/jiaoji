import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { EventRecap, type OwnedEvent } from "@jiaoji/schema";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { Workspace } from "../manage";
import { Sheet } from "./ui";
import { useCommand } from "./resources";

type Proposal = { text: string; hint: string };
export function useRecap(event: OwnedEvent) {
  const [draft, set] = useState<Proposal>();
  const [busy, wait] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  // 只有主办方点击起草才发请求，带锚点的旧链接、刷新或返回不会再次调用模型。
  async function start() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    wait(true);
    set(undefined);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
    try {
      const raw = await api("/events/" + event.id + "/recap", "POST", {}, signal);
      if (controller.signal.aborted) return;
      const source = EventRecap.parse(raw);
      const hint =
        source.source === "ai"
          ? "AI 起草，请核对日程、到场人数和作品。"
          : "先用通用草稿，请按实际情况修改。";
      set({ text: source.text, hint });
    } catch (error) {
      if (!controller.signal.aborted)
        set({
          text: "谢谢大家参加“" + event.info.title + "”！",
          hint: errorText(error) + " 已改用通用草稿，请核对后发送。",
        });
    } finally {
      active.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }
  return { draft, busy, start };
}

type AnnouncementProps = Workspace & { proposal: ReturnType<typeof useRecap> };
function useAnnouncement({ event, onChange, route, proposal }: AnnouncementProps) {
  const recap = route.anchor === "recap";
  const command = useCommand();
  const [initial] = useState(event.announcement);
  const [draft, update] = useState<string>();
  const [sent, mark] = useState<string>();
  const current = event.announcement;
  const value = draft ?? (recap ? (proposal.draft?.text ?? "") : initial);
  const changed = sent === undefined && initial !== current;
  function send(announcement: string) {
    if (changed || announcement === current || command.busy) return;
    void command.run<OwnedEvent>("/events/" + event.id, "PATCH", { announcement }, (saved) => {
      onChange(saved);
      mark(saved.announcement);
    });
  }
  function edit(text: string) {
    update(text);
    command.clear();
  }
  return { ...command, edit, changed, proposal, value, send, sent, current, recap };
}

function Sent({ text }: { text: string }) {
  return (
    <>
      <p className="ap-ok" role="status">
        {text ? "已发布到活动主页，站内通知已提交。" : "已撤下公告。"}
      </p>
      {text && (
        <>
          <p className="org-note" style={{ whiteSpace: "pre-wrap" }}>
            {text}
          </p>
          <CopyButton value={text} label="复制到微信群" className="host-primary" />
        </>
      )}
    </>
  );
}

function SendButtons({
  busy,
  changed,
  value,
  current,
  send,
  recap,
}: ReturnType<typeof useAnnouncement>) {
  return (
    <>
      {" "}
      <button
        type="button"
        className="host-primary"
        disabled={busy || changed || !value.trim() || value.trim() === current}
        onClick={() => send(value.trim())}
      >
        {busy ? "正在处理…" : recap ? "确认发送回顾" : "发送通知"}
      </button>
      {!recap && current && (
        <button
          className="ap-link"
          type="button"
          disabled={busy || changed}
          onClick={() => send("")}
        >
          撤下公告
        </button>
      )}
    </>
  );
}

function ProposalHint({ draft, busy, start }: ReturnType<typeof useRecap>) {
  if (!draft && !busy)
    return (
      <button className="ap-link" type="button" onClick={() => void start()}>
        帮我起草回顾
      </button>
    );
  return (
    <p role="status" className="org-note">
      {draft?.hint ?? "正在起草回顾，也可以直接写…"}
    </p>
  );
}
function Compose({ state, count }: { state: ReturnType<typeof useAnnouncement>; count: number }) {
  const { issue, recap, proposal, busy, value, current, changed, edit } = state;
  return (
    <>
      <p>
        将通知 {count}{" "}
        位已报名的人。仅发站内通知，不发短信或微信。正文也会显示在邀请页，拿到链接的人都能看到，请勿填写私人信息。
        {current && "发送后会替换主页上的原公告。"}
      </p>
      {recap && <ProposalHint {...proposal} />}
      <textarea
        className="ap-textarea"
        aria-label={recap ? "回顾内容" : "通知内容"}
        rows={6}
        value={value}
        maxLength={500}
        disabled={busy}
        onChange={(e) => edit(e.target.value)}
        placeholder="写一句想告诉大家的话"
      />
      {issue && (
        <p className="ev-error" role="alert">
          {issue} 请重试。
        </p>
      )}
      {changed && <p role="alert">原公告刚有变动，请先复制你的草稿，关闭后再核对。</p>}
      <SendButtons {...state} />
    </>
  );
}

export function Announcement(props: AnnouncementProps) {
  const state = useAnnouncement(props);
  return (
    <Sheet
      title={state.recap ? "发回顾" : "发通知"}
      busy={state.busy}
      close={() => props.route.close()}
    >
      {state.sent === undefined ? (
        <Compose state={state} count={props.event.member_count} />
      ) : (
        <Sent text={state.sent} />
      )}
    </Sheet>
  );
}

export function LastAnnouncement({ event }: Workspace) {
  if (!event.announcement) return null;
  return (
    <section className="org-stack console-last">
      <h2>最近的通知</h2>
      <p>{event.announcement}</p>
      <div className="org-row">
        <CopyButton value={event.announcement} label="复制到微信群" />
        <a className="ap-link" href="#event-announcement">
          修改或撤下
        </a>
      </div>
    </section>
  );
}
