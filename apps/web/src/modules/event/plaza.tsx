"use client";

/**
 * 活动广场：本场成员和主办方发图文帖、评论、点赞，主办方可以置顶和删帖。
 * 帖子里不允许联系方式（后端会拒绝并说明原因）。图片先压缩再上传，发帖时按 id 带上。
 */
import type {
  EventPost,
  PostComment,
  PostComments,
  PostLike,
  PostPage,
  UploadedImage,
} from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import { avatarStyle, avatarText } from "./avatar";
import { Lightbox } from "./lightbox";
import {
  COMMENT_BODY_MAX,
  imageUrl,
  POST_BODY_MAX,
  POST_IMAGES_MAX,
  prepareImage,
  timeAgo,
  uploadImage,
} from "./plaza-api";

export function Plaza({ eventId }: { eventId: string }) {
  const [items, setItems] = useState<EventPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [viewing, setViewing] = useState<{ images: string[]; index: number }>({
    images: [],
    index: 0,
  });

  const load = useCallback(
    async (from?: string) => {
      try {
        const page = await api<PostPage>(
          `/events/${eventId}/posts${from ? `?cursor=${encodeURIComponent(from)}` : ""}`,
        );
        setItems((current) => (from ? [...current, ...page.items] : page.items));
        setCursor(page.next_cursor);
        setState("ready");
      } catch (failure) {
        setError(errorText(failure));
        setState("error");
      }
    },
    [eventId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  function posted(post: EventPost) {
    // 新帖放在置顶的后面、其余的最前面
    setItems((current) => {
      const pinned = current.filter((item) => item.pinned);
      return [...pinned, post, ...current.filter((item) => !item.pinned)];
    });
  }
  // 置顶或取消置顶后，置顶的排最前；其余保持原来的顺序（排序是稳定的）
  const replace = (post: EventPost) =>
    setItems((current) =>
      current
        .map((item) => (item.id === post.id ? post : item))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    );
  const remove = (id: string) => setItems((current) => current.filter((item) => item.id !== id));

  return (
    <div className="pz">
      <Composer eventId={eventId} onPosted={posted} />

      {state === "loading" && <p className="pz-note">正在打开广场…</p>}
      {state === "error" && (
        <p className="pz-note" role="alert">
          {error}{" "}
          <button type="button" className="pz-link" onClick={() => void load()}>
            重试
          </button>
        </p>
      )}
      {state === "ready" && items.length === 0 && (
        <div className="pz-empty">
          <b aria-hidden="true">💬</b>
          <h3>广场还没有人说话</h3>
          <p>来发第一条吧：打个招呼，说说你想认识什么样的人，或者晒一张现场的照片。</p>
        </div>
      )}

      <ul className="pz-list">
        {items.map((post) => (
          <li key={post.id}>
            <PostCard
              eventId={eventId}
              post={post}
              onChange={replace}
              onRemove={() => remove(post.id)}
              onView={(images, index) => setViewing({ images, index })}
            />
          </li>
        ))}
      </ul>

      {cursor && (
        <button
          type="button"
          className="ev-ghost pz-more"
          disabled={more}
          onClick={async () => {
            setMore(true);
            await load(cursor);
            setMore(false);
          }}
        >
          {more ? "正在加载…" : "看更早的"}
        </button>
      )}

      <Lightbox
        images={viewing.images}
        index={viewing.index}
        onIndex={(index) => setViewing((current) => ({ ...current, index }))}
        onClose={() => setViewing({ images: [], index: 0 })}
      />
    </div>
  );
}

type Attachment = {
  key: number;
  preview: string;
  status: "uploading" | "done" | "error";
  image?: UploadedImage;
  message?: string;
};

function Composer({ eventId, onPosted }: { eventId: string; onPosted: (post: EventPost) => void }) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const counter = useRef(0);

  // 离开页面时释放预览图占用的内存
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setError("");
    const room = POST_IMAGES_MAX - files.length;
    if (room <= 0) return setError(`一条帖子最多 ${POST_IMAGES_MAX} 张图`);
    for (const file of Array.from(list).slice(0, room)) {
      const key = (counter.current += 1);
      const preview = URL.createObjectURL(file);
      previews.current.push(preview);
      setFiles((current) => [...current, { key, preview, status: "uploading" }]);
      try {
        const image = await uploadImage(eventId, await prepareImage(file));
        setFiles((current) =>
          current.map((item) => (item.key === key ? { ...item, status: "done", image } : item)),
        );
      } catch (failure) {
        setFiles((current) =>
          current.map((item) =>
            item.key === key ? { ...item, status: "error", message: errorText(failure) } : item,
          ),
        );
      }
    }
    if (input.current) input.current.value = "";
  }

  const uploading = files.some((item) => item.status === "uploading");
  const ready = files.filter((item) => item.status === "done" && item.image);
  const canPost = !busy && !uploading && (body.trim().length > 0 || ready.length > 0);

  async function submit() {
    if (!canPost) return;
    setBusy(true);
    setError("");
    try {
      const post = await api<EventPost>(`/events/${eventId}/posts`, "POST", {
        body: body.trim(),
        image_ids: ready.map((item) => item.image!.id),
      });
      onPosted(post);
      setBody("");
      setFiles([]);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="pz-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="pz-sr" htmlFor="pz-body">
        发一条帖子
      </label>
      <textarea
        id="pz-body"
        value={body}
        maxLength={POST_BODY_MAX}
        rows={3}
        placeholder="说点什么：打个招呼、问个问题、约个饭，或者晒一张照片"
        onChange={(event) => setBody(event.target.value)}
      />

      {files.length > 0 && (
        <ul className="pz-attach" aria-label="要发的图片">
          {files.map((item) => (
            <li key={item.key} data-status={item.status}>
              <img src={item.preview} alt="" />
              {item.status === "uploading" && <span className="pz-attach-state">上传中…</span>}
              {item.status === "error" && (
                <span className="pz-attach-state" title={item.message}>
                  失败
                </span>
              )}
              <button
                type="button"
                aria-label="去掉这张图"
                onClick={() =>
                  setFiles((current) => current.filter((file) => file.key !== item.key))
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.some((item) => item.status === "error") && (
        <p className="pz-error" role="alert">
          {files.find((item) => item.status === "error")?.message}
        </p>
      )}
      {error && (
        <p className="pz-error" role="alert">
          {error}
        </p>
      )}

      <div className="pz-composer-bar">
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => void pick(event.target.files)}
        />
        <button
          type="button"
          className="ev-ghost pz-add"
          disabled={files.length >= POST_IMAGES_MAX}
          onClick={() => input.current?.click()}
        >
          加图片 {files.length > 0 && `${files.length}/${POST_IMAGES_MAX}`}
        </button>
        <span className="pz-count" aria-live="polite">
          {body.length > POST_BODY_MAX - 200 ? `${body.length}/${POST_BODY_MAX}` : ""}
        </span>
        <button type="submit" className="ev-primary pz-send" disabled={!canPost}>
          {busy ? "正在发…" : "发布"}
        </button>
      </div>
    </form>
  );
}

function PostCard({
  eventId,
  post,
  onChange,
  onRemove,
  onView,
}: {
  eventId: string;
  post: EventPost;
  onChange: (post: EventPost) => void;
  onRemove: () => void;
  onView: (images: string[], index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const urls = post.images.map((image) => imageUrl(eventId, image.id));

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

  return (
    <article className="pz-post" data-pinned={post.pinned || undefined}>
      <header>
        <b style={avatarStyle(post.author.display_name)} aria-hidden="true">
          {avatarText(post.author.display_name)}
        </b>
        <div>
          <h3>
            {post.author.handle ? (
              <a href={`/p/${encodeURIComponent(post.author.handle)}`}>
                {post.author.display_name}
              </a>
            ) : (
              post.author.display_name
            )}
            {post.author.role === "organizer" && <small>主办方</small>}
            {post.pinned && <small data-kind="pin">置顶</small>}
          </h3>
          <time dateTime={post.created_at}>{timeAgo(post.created_at)}</time>
        </div>
      </header>

      {post.body && <p className="pz-body">{post.body}</p>}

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
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          评论 {post.comment_count > 0 && <em>{post.comment_count}</em>}
        </button>
        <span className="pz-spacer" />
        {post.can_pin && (
          <button
            type="button"
            className="pz-act"
            disabled={busy}
            onClick={() =>
              act(
                () =>
                  api<{ pinned: boolean }>(`/events/${eventId}/posts/${post.id}/pin`, "PUT", {
                    pinned: !post.pinned,
                  }),
                (result) => onChange({ ...post, pinned: result.pinned }),
              )
            }
          >
            {post.pinned ? "取消置顶" : "置顶"}
          </button>
        )}
        {post.can_delete && (
          <button
            type="button"
            className="pz-act"
            data-danger
            disabled={busy}
            onClick={() => {
              if (!window.confirm("删除这条帖子？图片和评论会一起删掉，删了找不回来。")) return;
              void act(() => api<void>(`/events/${eventId}/posts/${post.id}`, "DELETE"), onRemove);
            }}
          >
            删除
          </button>
        )}
      </footer>
      {error && (
        <p className="pz-error" role="alert">
          {error}
        </p>
      )}

      {open && (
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
