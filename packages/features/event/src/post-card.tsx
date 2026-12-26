"use client";

/**
 * 一条帖子：作者、正文、图片、点赞评论，以及本人和主办方的操作（编辑、置顶、删除）。
 * 列表里正文太长会收起；点帖子打开详情（detail 模式不收起，评论直接展开）。
 */
import type { EventPost, PostComment, PostComments, PostLike } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { COMMENT_BODY_MAX, imageUrl, timeAgo } from "./plaza-api";

/** 列表里超过这么多字（或行）就收起 */
const CLAMP_CHARS = 220;
const CLAMP_LINES = 6;

export function PostCard({
  eventId,
  post,
  detail = false,
  onChange,
  onRemove,
  onEdit,
  onOpen,
  onView,
}: {
  eventId: string;
  post: EventPost;
  detail?: boolean;
  onChange: (post: EventPost) => void;
  onRemove: () => void;
  onEdit: () => void;
  /** 列表里点帖子或“评论”打开详情；详情里不传 */
  onOpen?: () => void;
  onView: (images: string[], index: number) => void;
}) {
  const [commentsOpen, setCommentsOpen] = useState(detail);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const urls = post.images.map((image) => imageUrl(eventId, image.id));
  const long = post.body.length > CLAMP_CHARS || post.body.split("\n").length > CLAMP_LINES;
  const clamped = !detail && long;

  async function act<T>(run: () => Promise<T>, done: (result: T) => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      done(await run());
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const hasMenu = post.can_edit || post.can_pin || post.can_delete;

  return (
    <article
      className="pz-post"
      data-pinned={post.pinned || undefined}
      data-kind={post.kind}
      data-detail={detail || undefined}
    >
      <header>
        <b style={avatarStyle(post.author.display_name)} aria-hidden="true">
          {avatarText(post.author.display_name)}
        </b>
        <div className="pz-who">
          <h3>
            {post.author.handle ? (
              <a href={`/p/${encodeURIComponent(post.author.handle)}`}>
                {post.author.display_name}
              </a>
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
        {hasMenu && (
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
              {post.can_pin && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={(event) => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    void act(
                      () =>
                        api<{ pinned: boolean }>(`/events/${eventId}/posts/${post.id}/pin`, "PUT", {
                          pinned: !post.pinned,
                        }),
                      (result) => onChange({ ...post, pinned: result.pinned }),
                    );
                  }}
                >
                  {post.pinned ? "取消置顶" : "置顶"}
                </button>
              )}
              {post.can_delete && (
                <button
                  type="button"
                  role="menuitem"
                  data-danger
                  disabled={busy}
                  onClick={(event) => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    if (!window.confirm("删除这条帖子？图片和评论会一起删掉，删了找不回来。"))
                      return;
                    void act(
                      () => api<void>(`/events/${eventId}/posts/${post.id}`, "DELETE"),
                      onRemove,
                    );
                  }}
                >
                  删除
                </button>
              )}
            </div>
          </details>
        )}
      </header>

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

      <footer>
        <button
          type="button"
          className="pz-act"
          aria-pressed={post.liked}
          disabled={busy}
          onClick={() =>
            act(
              () => api<PostLike>(`/events/${eventId}/posts/${post.id}/like`, "POST"),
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
      </footer>
      {error && (
        <p className="pz-error" role="alert">
          {error}
        </p>
      )}

      {commentsOpen && (
        <Comments
          eventId={eventId}
          post={post}
          onCount={(count) => onChange({ ...post, comment_count: count })}
        />
      )}
    </article>
  );
}

function Comments({
  eventId,
  post,
  onCount,
}: {
  eventId: string;
  post: EventPost;
  onCount: (count: number) => void;
}) {
  const [items, setItems] = useState<PostComment[] | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/events/${eventId}/posts/${post.id}/comments`;

  useEffect(() => {
    api<PostComments>(base).then(
      (result) => setItems(result.items),
      (failure) => setError(errorText(failure)),
    );
  }, [base]);

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const comment = await api<PostComment>(base, "POST", { body: text.trim() });
      setItems((current) => [...(current ?? []), comment]);
      onCount(post.comment_count + 1);
      setText("");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pz-comments">
      {items === null && !error && <p className="pz-note">正在打开评论…</p>}
      {items?.length === 0 && <p className="pz-note">还没有评论，来说第一句。</p>}
      <ul>
        {items?.map((comment) => (
          <li key={comment.id}>
            <b style={avatarStyle(comment.author.display_name)} aria-hidden="true">
              {avatarText(comment.author.display_name)}
            </b>
            <div>
              <p>
                <strong>{comment.author.display_name}</strong>
                {comment.author.role === "organizer" && <small>主办方</small>}
                <time dateTime={comment.created_at}>{timeAgo(comment.created_at)}</time>
              </p>
              <p>{comment.body}</p>
            </div>
            {comment.can_delete && (
              <button
                type="button"
                className="pz-link"
                aria-label="删除这条评论"
                onClick={async () => {
                  try {
                    await api<void>(`${base}/${comment.id}`, "DELETE");
                    setItems(
                      (current) => current?.filter((item) => item.id !== comment.id) ?? null,
                    );
                    onCount(Math.max(0, post.comment_count - 1));
                  } catch (failure) {
                    setError(errorText(failure));
                  }
                }}
              >
                删除
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="pz-sr" htmlFor={`pz-c-${post.id}`}>
          写评论
        </label>
        <input
          id={`pz-c-${post.id}`}
          value={text}
          maxLength={COMMENT_BODY_MAX}
          placeholder="写评论…"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="ev-primary" disabled={busy || !text.trim()}>
          发送
        </button>
      </form>
      {error && (
        <p className="pz-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
