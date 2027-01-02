import { useState } from "react";
import type { OwnedEvent } from "@jiaoji/schema";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { Workspace } from "../manage";
import { Sheet } from "./ui";
import { useResource } from "./resources";
import { announcementAuthor, recapProposal, useAnnouncementTask } from "./announcement-author";
import {
  announcementRequest,
  changedAnnouncement,
  publicAnnouncement,
  recipients,
  useDelivery,
  writable,
  type Confirmation,
} from "./announcement-delivery";

type Proposal = { text: string; hint: string };
export function useRecap(event: OwnedEvent) {
  const [draft, set] = useState<Proposal>();
  const [author] = useState(announcementAuthor);
  const { loading, error, load } = useResource(author);
  const { busy, run, issue } = useAnnouncementTask();
  // 只有主办方点击起草才发请求，带锚点的旧链接、刷新或返回不会再次调用模型。
  function start() {
    if (!writable(event)) return;
    return run(async (signal) => {
      set(undefined);
      const proposal = await recapProposal(event.id, author, signal);
      if (!signal.aborted) set(proposal);
    });
  }
  return { draft, busy, start, author, loading, error, load, issue };
}

type AnnouncementProps = Pick<Workspace, "event" | "onChange"> & {
  route: Pick<Workspace["route"], "anchor" | "close">;
  proposal: ReturnType<typeof useRecap>;
};

function useInputs(original: string, clear: () => void) {
  const [draft, update] = useState<string>();
  const [publish, choose] = useState(false);
  function edit(text: string) {
    update(text);
    clear();
  }
  function showOnInvite(checked: boolean) {
    choose(checked);
    clear();
  }
  return { value: draft ?? original, publish, edit, showOnInvite };
}

function useAnnouncement({ event, onChange, route, proposal }: AnnouncementProps) {
  const recap = route.anchor === "recap";
  const [initial] = useState(event);
  const delivery = useDelivery(initial, event, onChange, proposal.author);
  const current = initial.announcement;
  const inputs = useInputs(recap ? (proposal.draft?.text ?? "") : current, delivery.clear);
  const changed = changedAnnouncement(delivery.sent?.saved ?? initial, event);
  const request = announcementRequest(initial, inputs.value, inputs.publish);
  const sameText = request.announcement === current;
  const scopeOnly = sameText && !!current && inputs.publish !== publicAnnouncement(initial);
  const disabled = delivery.busy || changed || !request.announcement || (sameText && !scopeOnly);
  function send() {
    if (!disabled) delivery.send(request);
  }
  function remove() {
    if (!recap && !changed && current) delivery.send(announcementRequest(initial, ""));
  }
  return {
    ...delivery,
    ...inputs,
    changed,
    proposal,
    send,
    current,
    recap,
    scopeOnly,
    disabled,
    remove,
  };
}

function Sent({ saved, checked, scopeOnly }: Confirmation) {
  const text = saved.announcement;
  const audience = publicAnnouncement(saved) ? "邀请页也能看到正文。" : "正文仅本场成员可见。";
  const status = checked
    ? "已核对当前公告，没有再次发送。"
    : scopeOnly
      ? "已更新可见范围，没有重复通知。"
      : "已保存公告，站内通知按发送时的报名情况提交。";
  return (
    <>
      <p className="ap-ok" role="status">
        {text ? status + audience : "已撤下公告。"}
      </p>
      {text && (
        <>
          <p className="org-note" style={{ whiteSpace: "pre-wrap" }}>
            {text}
          </p>
          <CopyButton value={text} label="复制群消息" className="host-primary" />
          <small>复制后请自行粘贴到微信群。</small>
        </>
      )}
    </>
  );
}

type Editor = ReturnType<typeof useAnnouncement>;

function SendButtons(state: Editor) {
  const { busy, changed, current, send, recap, disabled, scopeOnly, remove } = state;
  const label = scopeOnly
    ? state.publish
      ? "也在邀请页展示"
      : "改为仅本场成员可见"
    : recap
      ? "确认发送回顾"
      : "发送通知";
  return (
    <>
      <button type="button" className="host-primary" disabled={disabled} onClick={send}>
        {state.checking ? "正在核对发送结果…" : busy ? "正在处理…" : label}
      </button>
      {!recap && current && (
        <button className="ap-link" type="button" disabled={busy || changed} onClick={remove}>
          撤下公告
        </button>
      )}
    </>
  );
}

function ProposalHint({ draft, busy, start, issue }: ReturnType<typeof useRecap>) {
  if (!draft && !busy)
    return (
      <>
        {issue && <p role="alert">{issue}</p>}
        <button className="ap-link" type="button" onClick={() => void start()}>
          {issue ? "重新起草" : "帮我起草回顾"}
        </button>
      </>
    );
  return (
    <p role="status" className="org-note">
      {draft?.hint ?? "正在起草回顾，也可以直接写…"}
    </p>
  );
}
function Audience({ state, count }: { state: Editor; count: number }) {
  return (
    <div className="org-inputs">
      <label className="org-check">
        <input
          type="checkbox"
          checked={state.publish}
          disabled={state.busy || state.changed}
          onChange={(event) => state.showOnInvite(event.target.checked)}
        />
        <span>
          同时展示在邀请页
          <small>
            {state.publish
              ? "拿到链接的人都能看到正文，请勿填写私人信息。"
              : "默认仅本场成员可见。"}
          </small>
        </span>
      </label>
      <p className="org-note">
        {state.scopeOnly ? (
          "只改可见范围，不重复发通知。"
        ) : (
          <>
            按当前报名情况，预计通知 {count}{" "}
            位已报名的人，不含你本人、待审核和候补的人。仅发站内通知，不发短信或微信。
          </>
        )}
        {state.current && !state.scopeOnly && "发送后会替换原公告。"}
      </p>
    </div>
  );
}

function Compose({ state, count }: { state: Editor; count: number }) {
  const { issue, recap, proposal, busy, value, changed, edit } = state;
  return (
    <>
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
      <Audience state={state} count={count} />
      {issue && !changed && (
        <p className="ev-error" role="alert">
          {issue} 请核对后重试。
        </p>
      )}
      {changed && <p role="alert">公告或可见范围有变，请先复制你的草稿，关闭后再核对。</p>}
      <SendButtons {...state} />
    </>
  );
}

export function Announcement(props: AnnouncementProps) {
  const state = useAnnouncement(props);
  const { loading, error, load } = props.proposal;
  return (
    <Sheet
      title={state.recap ? "发回顾" : "发通知"}
      busy={state.busy}
      close={() => props.route.close()}
    >
      {!writable(props.event) ? (
        <p role="alert">无法核对公告可见范围，请刷新后再试。</p>
      ) : loading ? (
        <p role="status">正在核对账号…</p>
      ) : error ? (
        <p role="alert">
          {error}
          <button className="ap-link" type="button" onClick={load}>
            重新核对
          </button>
        </p>
      ) : state.sent === undefined ? (
        <Compose state={state} count={recipients(props.event)} />
      ) : state.changed ? (
        <p role="alert">公告又有变动，请关闭后核对最新通知。</p>
      ) : (
        <Sent {...state.sent} />
      )}
    </Sheet>
  );
}

export function LastAnnouncement({ event }: Pick<Workspace, "event">) {
  if (!event.announcement) return null;
  return (
    <section className="org-stack console-last">
      <h2>最近的通知</h2>
      <small>{publicAnnouncement(event) ? "本场成员和邀请页访客可见" : "仅本场成员可见"}</small>
      <p>{event.announcement}</p>
      <div className="org-row">
        <CopyButton value={event.announcement} label="复制群消息" />
        <a className="ap-link" href="#event-announcement">
          修改或撤下
        </a>
      </div>
    </section>
  );
}
