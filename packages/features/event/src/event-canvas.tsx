"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { missingForPublish, type OwnedEvent } from "@jiaoji/schema";
import { ApiFailure, errorText, loginUrl } from "@jiaoji/api-client";
import { MODULE_PATH } from "@jiaoji/web-kit/lib/threads";
import { Poster } from "./poster";
import { PosterBackground, usePosterBackground } from "./poster-background";
import { answerProposal, previewFor } from "./create-event/conversation";
import { PendingChanges } from "./create-event/review";
import "./create-event/canvas.css";

type Status = "loading" | "empty" | "error" | "ready" | "denied" | "expired";

export type CanvasTarget = {
  conversationId: string;
  status: Status;
  eventId?: string;
  pending: boolean;
  published: boolean;
};

type CanvasProps = {
  conversationId: string;
  refreshKey?: number;
  siteOrigin?: string;
  onTarget?: (target: CanvasTarget) => void;
};

type Snapshot = { status: Status; event?: OwnedEvent; problem?: string; refreshKey?: number };

function failureState(error: unknown): Snapshot {
  if (error instanceof ApiFailure && error.code === "unauthorized") return { status: "expired" };
  if (error instanceof ApiFailure && error.code === "forbidden") return { status: "denied" };
  return { status: "error", problem: errorText(error) };
}

function useCanvasTarget(
  { conversationId, refreshKey, onTarget }: CanvasProps,
  snapshot: Snapshot,
) {
  const { event } = snapshot;
  const pending = !!event?.pending;
  const eventId = event?.id;
  const published = event?.status === "published";
  const status = snapshot.refreshKey === refreshKey ? snapshot.status : "loading";
  useEffect(() => {
    onTarget?.({ conversationId, status, eventId, pending, published });
  }, [conversationId, eventId, onTarget, status, pending, published]);
}

function usePreview(props: CanvasProps, busy: boolean) {
  const { conversationId, refreshKey } = props;
  const [snapshot, setSnapshot] = useState<Snapshot>({ status: "loading" });
  const [attempt, retry] = useState(0);
  useCanvasTarget(props, snapshot);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    async function load() {
      try {
        const next = await previewFor(conversationId, signal);
        if (!signal.aborted)
          setSnapshot({ status: next ? "ready" : "empty", event: next ?? undefined, refreshKey });
      } catch (failure) {
        if (!signal.aborted) setSnapshot({ ...failureState(failure), refreshKey });
      }
      if (!signal.aborted && refreshKey === undefined) timer = window.setTimeout(load, 5000);
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [attempt, busy, conversationId, refreshKey]);
  function reload() {
    setSnapshot({ status: "loading" });
    retry((n) => n + 1);
  }
  return { snapshot, setSnapshot, reload };
}

function useCanvas(props: CanvasProps) {
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [problem, setProblem] = useState("");
  const { snapshot, setSnapshot, reload } = usePreview(props, busy);
  const background = usePosterBackground();
  async function save(change: () => Promise<OwnedEvent>) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setProblem("");
    try {
      setSnapshot({ status: "ready", event: await change(), refreshKey: props.refreshKey });
    } catch (error) {
      const failure = failureState(error);
      if (failure.status === "error") setProblem(errorText(error));
      else setSnapshot({ ...failure, refreshKey: props.refreshKey });
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return {
    snapshot,
    reload,
    busy,
    problem,
    background,
    save,
    conversationId: props.conversationId,
  };
}

type CanvasState = ReturnType<typeof useCanvas>;
type ReadyCanvas = CanvasState & { event: OwnedEvent };

function EmptyCanvas({ snapshot, reload }: CanvasState) {
  switch (snapshot.status) {
    case "loading":
      return <p role="status">正在读取活动预览…</p>;
    case "empty":
      return (
        <>
          <strong>还没有活动草稿</strong>
          <p>聊聊想办的活动，起草后可以在这里核对海报。也可以直接选活动类型和谁能来。</p>
          <Link href="/organizer/new" className="ev-ghost">
            直接填表
          </Link>
        </>
      );
    case "expired":
      return (
        <Link href={loginUrl(MODULE_PATH.event)} className="ev-ghost">
          重新登录查看草稿
        </Link>
      );
    case "denied":
      return <p role="alert">没有管理权限。请让这场活动的创建者重新确认你的身份。</p>;
    default:
      return (
        <>
          <p role="alert">无法读取活动预览。{snapshot.problem}</p>
          <button type="button" className="ev-ghost" onClick={reload}>
            重试预览
          </button>
        </>
      );
  }
}

function DraftManagement({ event }: { event: OwnedEvent }) {
  const missing = missingForPublish(event.info);
  const home = `/organizer/${event.id}`;
  return (
    <div className="ec-bar">
      <strong>草稿已保存，尚未公开</strong>
      {missing.length > 0 && <p>发布前还缺{missing.join("、")}。</p>}
      {!event.info.untimed && !event.info.starts_at && !event.info.ends_at && (
        <p>选“时间待定”可先开放报名。选“不设时间，手动推进”会在发布后立即开始。</p>
      )}
      {event.join_policy === "roster" && <p>请先导入名单并设置核验方式。</p>}
      <p>创建者可以在管理页发布并获取海报和二维码。日程等现场板块可以稍后再配。</p>
      <Link className="ev-primary" href={home}>
        管理草稿
      </Link>
      <Link className="ap-link" href={home + "#event-edit"}>
        手动修改
      </Link>
    </div>
  );
}

function NextStep({ canvas }: { canvas: ReadyCanvas }) {
  const { event, background, busy, save, conversationId } = canvas;
  if (event.pending) {
    return (
      <PendingChanges
        event={event}
        busy={busy}
        answer={(id, apply) => save(() => answerProposal(event.id, conversationId, id, apply))}
      />
    );
  }
  if (background.dirty || background.processing) return <p>请先保存或取消背景修改。</p>;
  if (event.status === "draft") return <DraftManagement event={event} />;
  return (
    <div className="ec-bar">
      <strong>已发布 · 邀请码 {event.code}</strong>
      <Link className="ev-primary" href={`/organizer/${event.id}`}>
        管理和分享
      </Link>
      <p>AI 建议的修改需要你逐次确认。</p>
    </div>
  );
}

function CanvasPoster({ canvas, siteOrigin }: { canvas: ReadyCanvas; siteOrigin?: string }) {
  const { event, background, save, busy } = canvas;
  const origin = siteOrigin ?? window.location.origin;
  return (
    <>
      <div className="ec-poster">
        <Poster
          id="canvas"
          info={event.info}
          code={event.code}
          url={event.code ? `${origin}/e/${event.code}` : null}
          eventId={event.id}
          posterId={event.settings.poster_id}
          preview={background.preview}
        />
      </div>
      {!event.pending && (
        <PosterBackground
          background={background}
          hasImage={!!event.settings.poster_id}
          disabled={busy}
          onSave={() => save(() => background.save(event))}
        />
      )}
    </>
  );
}

function ConversationCanvas(props: CanvasProps) {
  const canvas = useCanvas(props);
  const { event } = canvas.snapshot;
  if (!event) {
    return (
      <aside className="ec host-canvas host-canvas-empty" aria-label="活动预览">
        <EmptyCanvas {...canvas} />
      </aside>
    );
  }
  const ready = { ...canvas, event };
  return (
    <aside className="ec host-canvas" aria-label="活动预览" aria-busy={canvas.busy}>
      <CanvasPoster canvas={ready} siteOrigin={props.siteOrigin} />
      <NextStep canvas={ready} />
      {canvas.problem && !canvas.background.error && (
        <p role="alert" className="ev-error">
          {canvas.problem}
        </p>
      )}
    </aside>
  );
}

/** 切换对话时一起丢弃旧预览、未上传的背景图和待确认建议。 */
export function EventCanvas(props: CanvasProps) {
  return <ConversationCanvas key={props.conversationId} {...props} />;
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
