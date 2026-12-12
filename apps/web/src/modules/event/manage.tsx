"use client";

import type { EventMember, MemberAction, OwnedEvent } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure, errorText } from "./api";
import { CopyButton } from "./copy-button";
import { EventForm } from "./event-form";
import { Poster } from "./poster";
import { PosterDialog } from "./poster-dialog";
import { LoginPrompt } from "./shell";

export function CreateEvent() {
  const [checked, setChecked] = useState<"loading" | "in" | "out">("loading");

  // 没登录就先让人登录，免得填完一长串才发现存不了
  useEffect(() => {
    api("/account/me").then(
      () => setChecked("in"),
      () => setChecked("out"),
    );
  }, []);

  if (checked === "loading") return <p role="status">正在加载…</p>;
  if (checked === "out") return <LoginPrompt returnTo="/organizer/new" />;
  return (
    <div className="ap-stack">
      <h1>创建活动</h1>
      <EventForm
        event={null}
        onSaved={(event) => window.location.assign(`/organizer/${event.id}`)}
      />
    </div>
  );
}

export function ManageEvent({ id }: { id: string }) {
  const [event, setEvent] = useState<OwnedEvent | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<OwnedEvent>(`/events/${id}`).then(setEvent, (failure) => {
        if (failure instanceof ApiFailure && failure.code === "unauthorized") setSignedOut(true);
        else setError(errorText(failure));
      }),
    [id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (signedOut) return <LoginPrompt returnTo={`/organizer/${id}`} />;
  if (error) {
    return (
      <p role="alert" className="ev-error">
        {error}
      </p>
    );
  }
  if (!event) return <p role="status">正在加载…</p>;

  return (
    <div className="ap-stack">
      <div className="ap-title">
        <h1>{event.info.title || "还没起名字的活动"}</h1>
        <span className="ap-badge" data-state={event.status === "draft" ? "draft" : "active"}>
          {event.status === "draft" ? "草稿" : "已发布"}
        </span>
      </div>
      {event.code && <SharePanel event={event} code={event.code} onChange={setEvent} />}
      {event.status === "published" && <Members event={event} onChange={load} />}
      <EventForm event={event} onSaved={setEvent} />
    </div>
  );
}

function SharePanel({
  event,
  code,
  onChange,
}: {
  event: OwnedEvent;
  code: string;
  onChange: (event: OwnedEvent) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  // 这个组件只在浏览器拿到数据后渲染，可以直接用当前来源
  const url = `${window.location.origin}/e/${code}`;

  async function reset() {
    try {
      onChange(await api<OwnedEvent>(`/events/${event.id}/code`, "POST"));
      setConfirming(false);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <section className="ap-card">
      <h2>邀请别人参加</h2>
      <div className="ev-invite">
        <div>
          <div className="ev-invite-label">邀请码</div>
          <div className="ev-invite-code">{code}</div>
        </div>
        <CopyButton value={code} />
      </div>
      <p className="ap-url">{url}</p>
      <div className="ap-buttons">
        <CopyButton value={url} label="复制链接" />
        <a className="ev-ghost" href={`/e/${code}`}>
          查看主页
        </a>
        <PosterDialog title={event.info.title} label="下载海报" className="ev-primary">
          <Poster id="share" info={event.info} code={code} url={url} />
        </PosterDialog>
      </div>
      {confirming ? (
        <p className="ap-hint">
          换码后，旧链接和已经发出去的海报都会失效。
          <button type="button" className="ap-link" onClick={reset}>
            确认换码
          </button>
          <button type="button" className="ap-link" onClick={() => setConfirming(false)}>
            取消
          </button>
        </p>
      ) : (
        <button type="button" className="ap-link" onClick={() => setConfirming(true)}>
          换一个邀请码
        </button>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

function Members({ event, onChange }: { event: OwnedEvent; onChange: () => void }) {
  const [items, setItems] = useState<EventMember[] | null>(null);
  const [removing, setRemoving] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ items: EventMember[] }>(`/events/${event.id}/members`).then(
        (data) => setItems(data.items.filter((item) => item.role === "member")),
        (failure) => setError(errorText(failure)),
      ),
    [event.id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function act(userId: string, action: MemberAction) {
    setError("");
    try {
      await api(`/events/${event.id}/members/${userId}`, "PATCH", { action });
      setRemoving("");
      await load();
      onChange();
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  const order = { pending: 0, active: 1, removed: 2, left: 3 };
  const sorted = [...(items ?? [])].sort((a, b) => order[a.state] - order[b.state]);

  return (
    <section className="ap-card">
      <h2>
        成员 <small>{event.member_count} 人已报名</small>
        {event.pending_count > 0 && <small>，{event.pending_count} 人待审批</small>}
      </h2>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {items && sorted.length === 0 && (
        <p className="ap-empty">还没有人报名。把邀请码或海报发出去吧。</p>
      )}
      <ul className="ap-members">
        {sorted.map((member) => (
          <li key={member.user_id}>
            <span>
              {member.display_name}
              {member.state === "pending" && <span className="ap-badge">待审批</span>}
              {member.state === "removed" && (
                <span className="ap-badge" data-state="draft">
                  已移出
                </span>
              )}
            </span>
            <span className="ap-member-actions">
              {member.state === "pending" && (
                <>
                  <button
                    type="button"
                    className="ap-link"
                    onClick={() => act(member.user_id, "approve")}
                  >
                    通过
                  </button>
                  <button
                    type="button"
                    className="ap-link"
                    onClick={() => act(member.user_id, "reject")}
                  >
                    拒绝
                  </button>
                </>
              )}
              {member.state === "active" &&
                (removing === member.user_id ? (
                  <>
                    <button
                      type="button"
                      className="ap-link ap-danger"
                      onClick={() => act(member.user_id, "remove")}
                    >
                      确认移出
                    </button>
                    <button type="button" className="ap-link" onClick={() => setRemoving("")}>
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="ap-link"
                    onClick={() => setRemoving(member.user_id)}
                  >
                    移出
                  </button>
                ))}
              {member.state === "removed" && (
                <button
                  type="button"
                  className="ap-link"
                  onClick={() => act(member.user_id, "approve")}
                >
                  放回来
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
