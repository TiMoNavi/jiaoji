"use client";

import { errorText } from "@jiaoji/api-client";
import type { EventPhotos, EventPost } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { instancePath, postsPath, removed } from "./plaza-api";
import { photoPost, togglePostLike } from "./post-write";
import "./photo-post.css";

type Props = {
  eventId: string;
  instanceId?: string;
  photo: EventPhotos["items"][number];
  onRemove: () => void;
};

function usePhotoPost({ eventId, instanceId, photo, onRemove }: Props) {
  const [post, setPost] = useState<EventPost>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function act() {
    if (request.current) return;
    const path = instancePath(postsPath(eventId, "all") + "/" + photo.post_id, instanceId, true);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const current = post
        ? { ...post, ...(await togglePostLike(path)) }
        : await photoPost(path, photo, controller.signal);
      if (!controller.signal.aborted) setPost(current);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (removed(failure)) return onRemove();
      setPost(undefined);
      setError(errorText(failure));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return { post, busy, error, act };
}

export function PhotoPost(props: Props) {
  const { post, busy, error, act } = usePhotoPost(props);
  return (
    <aside className="pz-photo-post" aria-label="照片原帖">
      {error && <p role="alert">{error}</p>}
      {post && (
        <div>
          <strong>{post.author.display_name} 的原帖</strong>
          {post.body && <p>{post.body}</p>}
        </div>
      )}
      <button type="button" aria-pressed={post?.liked} disabled={busy} onClick={act}>
        {post
          ? (post.liked ? "已赞" : "赞原帖") + " · " + post.like_count
          : busy
            ? "正在查看…"
            : error
              ? "重新查看原帖"
              : "查看原帖和点赞"}
      </button>
    </aside>
  );
}
