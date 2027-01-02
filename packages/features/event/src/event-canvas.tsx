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
import { api, ApiFailure } from "@jiaoji/api-client";
import { Poster } from "./poster";
import { PosterBackground, usePosterBackground } from "./poster-background";

const POLL_MS = 5000;
const KIND_LABEL: Record<string, string> = {
  hackathon: "黑客松",
  academic: "学术会议",
  casual: "休闲活动",
  forum: "论坛 / 行业会",
  custom: "其他",
};

function backgroundError(_background: ReturnType<typeof usePosterBackground>, error: unknown) {
  console.error(error);
}

type CanvasProps = {
  conversationId: string;
  /** 变化时立即重新读取 */
  refreshKey?: number;
  siteOrigin?: string;
};

function useCanvasState() {
  const [event, setEvent] = useState<OwnedEvent | null>(null);
  const background = usePosterBackground();
  const [savingBackground, setSavingBackground] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [state, setState] = useState<"loading" | "empty" | "error" | "ready">("loading");
  return {
    event,
    background,
    savingBackground,
    setSavingBackground,
    reviewError,
    setReviewError,
    state,
    setState,
    setEvent,
  };
}

function useCanvas({ conversationId, refreshKey }: CanvasProps) {
  const canvas = useCanvasState();
  const { setEvent, setState } = canvas;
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
  return { ...canvas, conversationId };
}

type CanvasState = ReturnType<typeof useCanvas>;
type ReadyCanvas = CanvasState & { event: OwnedEvent };

async function publishEvent({
  event,
  background,
  setSavingBackground,
  setEvent,
  setState,
}: ReadyCanvas) {
  try {
    setSavingBackground(true);
    await background.save(event);
    const published = await api<OwnedEvent>(`/events/${event.id}/publish`, "POST");
    setEvent(published);
  } catch {
    setState("error");
  } finally {
    setSavingBackground(false);
  }
}

async function reviewChanges(canvas: ReadyCanvas, apply: boolean) {
  const { event, conversationId, setReviewError, setSavingBackground, setEvent } = canvas;
  setReviewError("");
  setSavingBackground(true);
  try {
    const next = await api<OwnedEvent>(
      `/events/${event.id}/conversation/${conversationId}/review`,
      "POST",
      { id: event.pending!.id, apply },
    );
    setEvent(next);
  } catch (failure) {
    setReviewError(
      failure instanceof Error ? failure.message : apply ? "确认修改失败" : "放弃修改失败",
    );
  } finally {
    setSavingBackground(false);
  }
}

function ReviewNotice({ event }: { event: OwnedEvent }) {
  if (!event.pending) return null;
  return (
    <>
      <strong>
        {event.status === "published"
          ? "AI 修改预览 · 尚未更新到已发布活动"
          : "请确认 AI 建议的活动类型"}
      </strong>
      <p>
        {event.status === "published"
          ? "检查活动内容。确认后，活动主页会同步更新。"
          : `AI 建议的活动类型是“${KIND_LABEL[event.pending.edit.kind ?? ""] ?? "其他"}”。确认后会写入草稿，仍需你检查并点击“发布活动”才会公开。`}
      </p>
    </>
  );
}

function PendingChanges({ canvas }: { canvas: ReadyCanvas }) {
  const { event, savingBackground, reviewError } = canvas;
  if (!event.pending) return null;
  return (
    <div className="ec-review" role="status">
      <ReviewNotice event={event} />
      <div>
        <button
          type="button"
          className="ev-ghost"
          disabled={savingBackground}
          onClick={() => reviewChanges(canvas, false)}
        >
          {event.status === "published" ? "放弃这批修改" : "保留当前类型"}
        </button>
        <button
          type="button"
          className="ev-primary"
          disabled={savingBackground}
          onClick={() => reviewChanges(canvas, true)}
        >
          {event.status === "published" ? "确认更新活动" : "确认活动类型"}
        </button>
      </div>
      {reviewError && (
        <p role="alert" className="ev-error">
          {reviewError}
        </p>
      )}
    </div>
  );
}

function DraftManagement({ event }: { event: OwnedEvent }) {
  return (
    <div className="ec-bar">
      <p>{event.is_owner ? "发布前请检查名单和核验方式。" : "请由创建者本人确认发布。"}</p>
      <Link className="ev-primary" href={`/organizer/${event.id}`}>
        管理草稿
      </Link>
    </div>
  );
}

function PublicationBar({ canvas }: { canvas: ReadyCanvas }) {
  const { event, background, savingBackground } = canvas;
  const missing = missingForPublish(event.info);
  if (event.pending) return <PendingChanges canvas={canvas} />;
  if (event.status === "draft" && (!event.is_owner || event.join_policy === "roster")) {
    return <DraftManagement event={event} />;
  }
  return event.status === "published" ? (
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
        disabled={missing.length > 0 || background.processing || savingBackground}
        onClick={() => publishEvent(canvas)}
      >
        发布活动
      </button>
    </div>
  );
}

function CanvasPoster({ canvas, siteOrigin }: { canvas: ReadyCanvas; siteOrigin?: string }) {
  const { event, background, savingBackground, setSavingBackground, setEvent } = canvas;
  const url = event.code && siteOrigin ? `${siteOrigin}/e/${event.code}` : null;
  async function saveBackground() {
    setSavingBackground(true);
    try {
      setEvent(await background.save(event));
    } catch (e) {
      backgroundError(background, e);
    } finally {
      setSavingBackground(false);
    }
  }
  return (
    <>
      <div className="ec-poster">
        <Poster
          id="canvas"
          info={event.info}
          code={event.code}
          url={url}
          eventId={event.id}
          posterId={event.settings.poster_id}
          preview={background.preview}
        />
      </div>

      <PosterBackground
        background={background}
        hasImage={!!event.settings.poster_id}
        disabled={savingBackground}
        onSave={event.status === "published" ? saveBackground : undefined}
      />
    </>
  );
}

export function EventCanvas(props: CanvasProps) {
  const canvas = useCanvas(props);
  const { event, state } = canvas;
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
  const ready = { ...canvas, event };
  return (
    <aside className="ec" aria-label="活动预览">
      <CanvasPoster canvas={ready} siteOrigin={props.siteOrigin} />
      <PublicationBar canvas={ready} />
      <p className="ec-note">
        {event.status === "published"
          ? "AI 对话中的修改先由你核对，确认后才会更新到活动主页。"
          : "海报二维码和邀请码在发布后生成。页面文字以你在对话里确认的为准。"}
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
