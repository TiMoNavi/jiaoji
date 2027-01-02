"use client";

/** 帖子详情：把一条帖子完整地打开（正文不收起、评论展开）。手机上整屏，电脑上居中的卡片。 */
import { CloudState } from "@jiaoji/web-kit/sky";
import type { EventPost } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { instancePath, plazaRequest, removed } from "./plaza-api";
import { PostCard } from "./post-card";

type PostDetailProps = {
  eventId: string;
  instanceId?: string;
  post: EventPost;
  onChange: (post: EventPost) => void;
  onRemove: () => void;
  onEdit: () => void;
  onView: (images: string[], index: number) => void;
  onClose: () => void;
};

function useCurrentPost({ eventId, instanceId, post, onChange, onRemove }: PostDetailProps) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const path = instancePath("/events/" + eventId + "/posts/" + post.id, instanceId);
    plazaRequest<EventPost>(path, "GET", undefined, controller.signal).then(
      (current) => {
        if (controller.signal.aborted) return;
        if (current?.id !== post.id) return onRemove();
        onChange(current);
        setReady(true);
      },
      (failure) => {
        if (controller.signal.aborted) return;
        if (removed(failure)) return onRemove();
        setError(errorText(failure));
      },
    );
    return () => controller.abort();
  }, [eventId, instanceId, post.id]);
  return { ready, error };
}

function DetailStatus({ error }: { error: string }) {
  if (error)
    return (
      <CloudState className="pz-error" role="alert">
        {error} 请返回广场重新打开。
      </CloudState>
    );
  return (
    <CloudState className="pz-note" role="status">
      正在打开帖子…
    </CloudState>
  );
}

export function PostDetail(props: PostDetailProps) {
  const { onClose, onRemove, onEdit } = props;
  const { ready, error } = useCurrentPost(props);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="pz-detail"
      aria-label="帖子详情"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
    >
      <div className="pz-detail-bar">
        <button type="button" className="pz-link" onClick={() => dialog.current?.close()}>
          ‹ 返回广场
        </button>
      </div>
      {!ready && <DetailStatus error={error} />}
      {ready && (
        <PostCard
          {...props}
          detail
          onRemove={() => {
            onRemove();
            dialog.current?.close();
          }}
          onEdit={() => {
            dialog.current?.close();
            onEdit();
          }}
        />
      )}
    </dialog>
  );
}
