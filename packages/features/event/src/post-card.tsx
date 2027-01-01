"use client";

/**
 * 一条帖子：作者、正文、图片、点赞评论，以及本人和主办方的操作（编辑、置顶、删除）。
 * 列表里正文太长会收起；点帖子打开详情（detail 模式不收起，评论直接展开）。
 */
import { SMALL_DEFAULT_AVATAR } from "@jiaoji/web-kit/lib/me";
import { CloudState } from "@jiaoji/web-kit/sky";
import type { EventPost } from "@jiaoji/schema";
import { useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { ReportContent } from "@jiaoji/web-kit/event/report-content";
import { imageUrl, instancePath, postAction, plazaRequest, removed, timeAgo } from "./plaza-api";

import { Comments } from "./post-comments";
import { changePost, togglePostLike } from "./post-write";

/** 列表里超过这么多字（或行）就收起 */
const CLAMP_CHARS = 220;
const CLAMP_LINES = 6;

type PostCardProps = {
  eventId: string;
  instanceId?: string;
  post: EventPost;
  detail?: boolean;
  onChange: (post: EventPost) => void;
  onRemove: () => void;
  onEdit: () => void;
  /** 列表里点帖子或“评论”打开详情；详情里不传 */
  onOpen?: () => void;
  onView: (images: string[], index: number) => void;
};

function usePostActions(detail: boolean, onRemove: () => void) {
  const [commentsOpen, setCommentsOpen] = useState(detail);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function act<T>(run: () => Promise<T>, done: (result: T) => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      done(await run());
    } catch (failure) {
      if (removed(failure)) return onRemove();
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { commentsOpen, setCommentsOpen, busy, error, act };
}

type Actions = ReturnType<typeof usePostActions>;
type PostControls = { card: PostCardProps; actions: Actions };

function PinButton({ card, actions }: PostControls) {
  const { post, eventId, onChange } = card;
  const { busy, act } = actions;
  const path = instancePath(`/events/${eventId}/posts/${post.id}`, card.instanceId);
  const toggle = () =>
    plazaRequest<{ pinned: boolean }>(postAction(path, "pin"), "PUT", { pinned: !post.pinned });
  return (
    <button
      type="button"
      role="menuitem"
      disabled={busy}
      onClick={(event) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        void act(
          () => changePost(path, toggle, (current) => ({ pinned: current.pinned })),
          (result) => onChange({ ...post, pinned: result.pinned }),
        );
      }}
    >
      {post.pinned ? "取消置顶" : "置顶"}
    </button>
  );
}

function DeleteButton({ card, actions }: PostControls) {
  const { post, eventId, onRemove } = card;
  const { busy, act } = actions;
  const path = instancePath(`/events/${eventId}/posts/${post.id}`, card.instanceId);
  const remove = () => plazaRequest<void>(path, "DELETE");
  const present = () => {
    throw new Error("帖子还在，删除未确认，请核对后重试。");
  };
  return (
    <button
      type="button"
      role="menuitem"
      data-danger
      disabled={busy}
      onClick={(event) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        if (!window.confirm("删除这条帖子？图片和评论会一起删掉，删了找不回来。")) return;
        void act(() => changePost(path, remove, present), onRemove);
      }}
    >
      删除
    </button>
  );
}

function PostMenu({ card, actions }: PostControls) {
  const { post, onEdit } = card;
  const hasMenu = post.can_edit || post.can_pin || post.can_delete;
  if (!hasMenu) return null;
  return (
    <details className="pz-menu">
      <summary aria-label="更多操作">⋯</summary>
      <div role="menu">
        {post.can_edit && (
          <button
            type="button"
            role="menuitem"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              onEdit();
            }}
          >
            编辑
          </button>
        )}
        {post.can_pin && <PinButton card={card} actions={actions} />}
        {post.can_delete && <DeleteButton card={card} actions={actions} />}
      </div>
    </details>
  );
}

function PostHeader({ card, actions }: PostControls) {
  const { post } = card;
  return (
    <header>
      <img className="pz-avatar" src={SMALL_DEFAULT_AVATAR} width={40} height={40} alt="" />
      <div className="pz-who">
        <h3>
          {post.author.handle ? (
            <a href={`/p/${encodeURIComponent(post.author.handle)}`}>{post.author.display_name}</a>
          ) : (
            post.author.display_name
          )}
          {post.author.role === "organizer" && <small>主办方</small>}
          {post.kind === "announcement" && <small data-kind="notice">公告</small>}
          {post.pinned && <small data-kind="pin">置顶</small>}
        </h3>
        <time dateTime={post.created_at}>
          {timeAgo(post.created_at)}
          {post.edited_at && <span title={`改于 ${timeAgo(post.edited_at)}`}> · 已编辑</span>}
        </time>
      </div>
      <PostMenu card={card} actions={actions} />
    </header>
  );
}

function PostText({ post, detail, onOpen }: PostCardProps) {
  const long = post.body.length > CLAMP_CHARS || post.body.split("\n").length > CLAMP_LINES;
  const clamped = !detail && long;
  return (
    <>
      {post.body && (
        <div className="pz-text">
          <p className="pz-body" data-clamp={clamped || undefined}>
            {post.body}
          </p>
          {clamped && onOpen && (
            <button type="button" className="pz-link" onClick={onOpen}>
              展开全文
            </button>
          )}
        </div>
      )}
    </>
  );
}

function PostImages({ eventId, instanceId, post, onView }: PostCardProps) {
  const urls = post.images.map((image) => imageUrl(eventId, image.id, instanceId));
  return (
    <>
      {post.images.length > 0 && (
        <ul className="pz-images" data-count={post.images.length}>
          {post.images.map((image, index) => (
            <li key={image.id}>
              <button
                type="button"
                aria-label={`查看第 ${index + 1} 张图`}
                onClick={() => onView(urls, index)}
              >
                <img
                  src={urls[index]}
                  alt=""
                  loading="lazy"
                  width={image.width}
                  height={image.height}
                  style={
                    post.images.length === 1
                      ? { aspectRatio: `${image.width} / ${image.height}` }
                      : undefined
                  }
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function PostFooter({ card, actions }: PostControls) {
  const { post, eventId, onChange, onOpen } = card;
  const { busy, act, commentsOpen, setCommentsOpen } = actions;
  const path = instancePath(`/events/${eventId}/posts/${post.id}`, card.instanceId);
  return (
    <footer>
      <button
        type="button"
        className="pz-act"
        aria-pressed={post.liked}
        disabled={busy}
        onClick={() =>
          act(
            () => togglePostLike(path),
            (result) => onChange({ ...post, liked: result.liked, like_count: result.like_count }),
          )
        }
      >
        {post.liked ? "已赞" : "赞"} {post.like_count > 0 && <em>{post.like_count}</em>}
      </button>
      <button
        type="button"
        className="pz-act"
        aria-expanded={commentsOpen}
        onClick={() => (onOpen ? onOpen() : setCommentsOpen(!commentsOpen))}
      >
        评论 {post.comment_count > 0 && <em>{post.comment_count}</em>}
      </button>
      {!post.can_edit && (
        <ReportContent
          instanceId={card.instanceId}
          eventId={eventId}
          kind="post"
          targetId={post.id}
        />
      )}
    </footer>
  );
}

export function PostCard(card: PostCardProps) {
  const { post, detail = false, eventId, onChange } = card;
  const actions = usePostActions(detail, card.onRemove);
  const { error, commentsOpen } = actions;
  return (
    <article
      className="pz-post"
      data-pinned={post.pinned || undefined}
      data-kind={post.kind}
      data-detail={detail || undefined}
    >
      <PostHeader card={card} actions={actions} />
      <PostText {...card} />
      <PostImages {...card} />
      <PostFooter card={card} actions={actions} />
      {error && (
        <CloudState className="pz-error" compact role="alert">
          {error}
        </CloudState>
      )}

      {commentsOpen && (
        <Comments
          eventId={eventId}
          instanceId={card.instanceId}
          post={post}
          onRemove={card.onRemove}
          onCount={(count) => onChange({ ...post, comment_count: count })}
        />
      )}
    </article>
  );
}
