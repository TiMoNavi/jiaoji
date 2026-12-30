import type { PeopleVisibility, OwnedEvent } from "@jiaoji/schema";
import { useLiveField } from "./live";
import { useState } from "react";

import { api, errorText } from "@jiaoji/api-client";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { EventEditorProps } from "./settings";
import { useCommand } from "./resources";

type InvitationProps = EventEditorProps & { code: string; ended?: boolean };
function useInvitation({ event, onChange }: InvitationProps) {
  const [confirming, setConfirming] = useState(false);
  const { run, issue: error, busy } = useCommand();
  function reset() {
    void run<OwnedEvent>("/events/" + event.id + "/code", "POST", undefined, (saved) => {
      onChange(saved);
      setConfirming(false);
    });
  }
  return { confirming, setConfirming, error, reset, busy };
}

function ResetInvitation({
  confirming,
  setConfirming,
  reset,
  busy,
}: ReturnType<typeof useInvitation>) {
  return (
    <>
      {confirming ? (
        <p className="ap-hint">
          换码后，旧链接和已经发出去的海报都会失效。
          <button type="button" className="ap-link" onClick={reset} disabled={busy}>
            {busy ? "正在换码…" : "确认换码"}
          </button>
          <button
            type="button"
            className="ap-link"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            取消
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="ap-link ap-share-reset"
          onClick={() => setConfirming(true)}
        >
          换一个邀请码
        </button>
      )}
    </>
  );
}

export function SharePanel(props: InvitationProps) {
  const { code } = props;
  const invitation = useInvitation(props);
  const { error } = invitation;
  // 这个组件只在浏览器拿到数据后渲染，可以直接用当前来源
  const url = `${window.location.origin}/e/${code}`;
  return (
    <section id="event-invite" className="ap-card ap-share">
      <h2>{props.ended ? "原邀请信息" : "邀请别人参加"}</h2>
      <div className="ap-share-code">
        <span>{code}</span>
        <CopyButton value={code} label="复制邀请码" />
      </div>
      <div className="ap-share-link">
        <span title={url}>{url}</span>
        <CopyButton value={url} label="复制链接" />
      </div>
      {props.ended ? (
        <p className="ap-hint">活动已结束，链接只用于查看活动信息。</p>
      ) : (
        <ResetInvitation {...invitation} />
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

const VISIBILITY: { value: PeopleVisibility; title: string; text: string }[] = [
  { value: "organizer", title: "只有我", text: "活动主页只显示人数" },
  { value: "members", title: "本场成员", text: "入场后能在主页看到都有谁" },
  { value: "public", title: "所有人", text: "拿到链接就能看到名单" },
];

function useVisibility({ event, onChange }: EventEditorProps) {
  const [saving, setSaving] = useState<PeopleVisibility | null>(null);
  const [error, setError] = useState("");

  async function choose(value: PeopleVisibility) {
    if (value === event.people_visibility) return;
    setSaving(value);
    setError("");
    try {
      onChange(
        await api<OwnedEvent>(
          `/events/${event.id}`,
          "PATCH",
          { people_visibility: value },
          AbortSignal.timeout(15000),
        ),
      );
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(null);
    }
  }
  return { saving, error, choose };
}

/** 参加者名单给谁看。只能由主办方在这里点，AI 工具改不了 */
export function Visibility(props: EventEditorProps) {
  const { event } = props;
  const { saving, error, choose } = useVisibility(props);
  return (
    <section id="event-visibility" className="ap-card ap-visibility">
      <h2>参加者名单给谁看</h2>
      <div role="radiogroup" aria-label="参加者名单给谁看">
        {VISIBILITY.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={event.people_visibility === option.value}
            disabled={saving !== null}
            onClick={() => choose(option.value)}
          >
            <b>{option.title}</b>
            <span>{saving === option.value ? "正在保存…" : option.text}</span>
          </button>
        ))}
      </div>
      <p className="ap-hint">名单里只有昵称，没有联系方式。</p>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

function useAnnouncement({ event, onChange }: EventEditorProps) {
  const [text, setText] = useLiveField(event.announcement);
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");

  async function save(announcement = text.trim()) {
    setState("saving");
    setError("");
    try {
      onChange(
        await api<OwnedEvent>(
          `/events/${event.id}`,
          "PATCH",
          { announcement },
          AbortSignal.timeout(15000),
        ),
      );
      setText(announcement);
      setState("saved");
    } catch (failure) {
      setError(errorText(failure));
      setState("");
    }
  }
  function withdraw() {
    void save("");
  }
  return { text, setText, state, setState, error, save, withdraw };
}

type AnnouncementActions = ReturnType<typeof useAnnouncement> & { current: string };
function PublishAnnouncement({ current, text, state, save, withdraw }: AnnouncementActions) {
  return (
    <div className="ap-buttons">
      <button
        type="button"
        className="ev-primary"
        disabled={state === "saving" || text.trim() === current}
        onClick={() => void save()}
      >
        {current ? "更新公告" : "发布公告"}
      </button>
      {current && (
        <button type="button" className="ap-link" disabled={state === "saving"} onClick={withdraw}>
          撤下
        </button>
      )}
      {state === "saved" && (
        <span role="status" className="ap-ok">
          {text ? "已显示在活动主页" : "已撤下公告"}
        </span>
      )}
    </div>
  );
}

/** 公告：显示在活动主页最上面，适合通知场地、时间的临时变化 */
export function Announcement(props: EventEditorProps) {
  const state = useAnnouncement(props);
  const { text, setText, setState, error } = state;
  return (
    <section id="event-announcement" className="ap-card">
      <h2>活动公告</h2>
      <textarea
        className="ap-textarea"
        rows={3}
        maxLength={500}
        disabled={state.state === "saving"}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setState("");
        }}
        placeholder="例如：场地改到 3 号楼，周六 8:30 开始签到"
      />
      <PublishAnnouncement {...state} current={props.event.announcement} />
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}
