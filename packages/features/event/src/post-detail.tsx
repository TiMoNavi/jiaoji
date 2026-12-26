"use client";

/** 帖子详情：把一条帖子完整地打开（正文不收起、评论展开）。手机上整屏，电脑上居中的卡片。 */
import type { EventPost } from "@jiaoji/schema";
import { useEffect, useRef } from "react";
import { PostCard } from "./post-card";

export function PostDetail({
  eventId,
  post,
  onChange,
  onRemove,
  onEdit,
  onView,
  onClose,
}: {
  eventId: string;
  post: EventPost;
  onChange: (post: EventPost) => void;
  onRemove: () => void;
  onEdit: () => void;
  onView: (images: string[], index: number) => void;
  onClose: () => void;
}) {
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
      <PostCard
        eventId={eventId}
        post={post}
        detail
        onChange={onChange}
        onRemove={() => {
          onRemove();
          dialog.current?.close();
        }}
        onEdit={() => {
          dialog.current?.close();
          onEdit();
        }}
        onView={onView}
      />
    </dialog>
  );
}
