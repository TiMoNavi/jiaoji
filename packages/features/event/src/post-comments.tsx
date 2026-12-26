import type { EventPost, PostComment, PostComments } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";
import { COMMENT_BODY_MAX, timeAgo } from "./plaza-api";

type CommentProps = {
  eventId: string;
  post: EventPost;
  onCount: (count: number) => void;
};

function useComments({ eventId, post, onCount }: CommentProps) {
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
  return { items, setItems, text, setText, error, setError, busy, base, send };
}

type CommentState = ReturnType<typeof useComments>;
type ThreadProps = { thread: CommentState; props: CommentProps };
async function deleteComment(comment: PostComment, { thread, props }: ThreadProps) {
  const { base, setItems, setError } = thread;
  const { onCount, post } = props;
  try {
    await api<void>(`${base}/${comment.id}`, "DELETE");
    setItems((current) => current?.filter((item) => item.id !== comment.id) ?? null);
    onCount(Math.max(0, post.comment_count - 1));
  } catch (failure) {
    setError(errorText(failure));
  }
}

function CommentList({ thread, props }: ThreadProps) {
  const { items } = thread;
  return (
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
              onClick={() => deleteComment(comment, { thread, props })}
            >
              删除
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Reply({ thread, props }: ThreadProps) {
  const { post } = props;
  const { text, setText, busy, send } = thread;
  return (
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
  );
}

export function Comments(props: CommentProps) {
  const thread = useComments(props);
  const { items, error } = thread;
  return (
    <div className="pz-comments">
      {items === null && !error && <p className="pz-note">正在打开评论…</p>}
      {items?.length === 0 && <p className="pz-note">还没有评论，来说第一句。</p>}
      <CommentList thread={thread} props={props} />
      <Reply thread={thread} props={props} />
      {error && (
        <p className="pz-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
