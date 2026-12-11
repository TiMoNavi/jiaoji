"use client";

/**
 * 办活动对话的右栏预览：对话里起草的活动，实时显示海报和还缺什么。
 *
 * 给工作台（任务 14）用，不依赖页面布局：
 * - 电脑：直接放进右栏，`<EventCanvas conversationId=… refreshKey=… />`；
 * - 手机：右栏收起，用 `<EventCanvasSheet …/>`，一个浮动按钮打开整屏弹窗，关掉回到对话。
 * `refreshKey` 在每次收到 `tool.finished`（event.propose）时加一，预览马上重新读取；
 * 没传时每 5 秒读一次。发布只能由主办方在这里点，AI 没有对应工具。
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { missingForPublish } from "@jiaoji/schema";
import type { OwnedEvent } from "@jiaoji/schema";
import { api, ApiFailure } from "./api";
import { Poster } from "./poster";

const POLL_MS = 5000;

export function EventCanvas({
  conversationId,
  refreshKey,
  siteOrigin,
}: {
  conversationId: string;
  /** 变化时立即重新读取 */
  refreshKey?: number;
  siteOrigin?: string;
}) {
  const [event, setEvent] = useState<OwnedEvent | null>(null);
  const [state, setState] = useState<"loading" | "empty" | "error" | "ready">("loading");
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const next = await api<OwnedEvent>(`/events/by-conversation/${conversationId}`);
      if (!alive.current) return;
      setEvent(next);
      setState("ready");
    } catch (failure) {
      if (!alive.current) return;
      // 还没开始起草时 404，是正常的
      setState(failure instanceof ApiFailure && failure.code === "not_found" ? "empty" : "error");
    }
  }, [conversationId]);

  useEffect(() => {
    alive.current = true;
    void load();
    const timer = refreshKey === undefined ? setInterval(load, POLL_MS) : undefined;
    return () => {
      alive.current = false;
      if (timer) clearInterval(timer);
    };
  }, [load, refreshKey]);

  async function publish() {
    if (!event) return;
    try {
      setEvent(await api<OwnedEvent>(`/events/${event.id}/publish`, "POST"));
    } catch {
      setState("error");
    }
  }

  if (state === "empty" || (state === "loading" && !event)) {
    return (
      <aside className="ec" aria-label="活动预览">
        <p className="ec-empty">
          {state === "loading" ? "正在读取…" : "聊着聊着，这里会长出活动海报"}
        </p>
      </aside>
    );
  }
  if (!event) {
    return (
      <aside className="ec" aria-label="活动预览">
        <p className="ec-empty" role="alert">
          预览读取失败，稍后会自动重试
        </p>
      </aside>
    );
  }

  const missing = missingForPublish(event.info);
  const url = event.code && siteOrigin ? `${siteOrigin}/e/${event.code}` : null;

  return (
    <aside className="ec" aria-label="活动预览">
      <div className="ec-poster">
        <Poster id="canvas" info={event.info} code={event.code} url={url} />
      </div>

      {event.status === "published" ? (
        <div className="ec-bar">
          <p>已发布，邀请码 {event.code}</p>
          <Link className="ev-primary" href={`/organizer/${event.id}`}>
            管理和分享
          </Link>
        </div>
      ) : (
        <div className="ec-bar">
          {missing.length > 0 ? (
            <p>
              发布前还缺：<b>{missing.join("、")}</b>
            </p>
          ) : (
            <p>必填项都齐了，看过没问题就发布。</p>
          )}
          <button
            type="button"
            className="ev-primary"
            disabled={missing.length > 0}
            onClick={publish}
          >
            发布活动
          </button>
        </div>
      )}
      <p className="ec-note">
        海报二维码和邀请码在发布后生成。页面文字以你在对话里确认的为准，AI 写的文案可以随时让它改。
      </p>
    </aside>
  );
}

/** 手机：浮动按钮 + 整屏弹窗 */
export function EventCanvasSheet(props: Parameters<typeof EventCanvas>[0]) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="ec-fab"
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        看预览
      </button>
      <dialog
        ref={dialog}
        className="ec-sheet"
        aria-label="活动预览"
        onClose={() => setOpen(false)}
      >
        <header>
          <b>活动预览</b>
          <button type="button" className="ev-ghost" onClick={() => dialog.current?.close()}>
            回到对话
          </button>
        </header>
        {/* 关着的时候不读取，省一次请求 */}
        {open && <EventCanvas {...props} />}
      </dialog>
    </>
  );
}
