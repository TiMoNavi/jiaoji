import { CloudState } from "@jiaoji/web-kit/sky";
import type { EventPost, PostComment, PostComments } from "@jiaoji/schema";
import { useEffect, useEffectEvent, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import {
  COMMENT_BODY_MAX,
  instancePath,
  postAction,
  plazaRequest,
  removed,
  timeAgo,
  uncertain,
} from "./plaza-api";

type CommentProps = {
  eventId: string;
  instanceId?: string;
  post: EventPost;
  onCount: (count: number) => void;
  onRemove: () => void;
};

function useComments({ eventId, instanceId, post, onRemove, onCount }: CommentProps) {
  const [items, setItems] = useState<PostComment[] | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const base = instancePath(`/events/${eventId}/posts/${post.id}/comments`, instanceId);
  const loaded = useEffectEvent((comments: PostComment[]) => {
    setItems(comments);
    if (post.comment_count !== comments.length) onCount(comments.length);
  });

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setItems(null);
    plazaRequest<PostComments>(base, "GET", undefined, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) loaded(result.items);
      },
      (failure) => {
        if (controller.signal.aborted) return;
        if (removed(failure)) onRemove();
        else setError(errorText(failure));
      },
    );
    return () => controller.abort();
  }, [base, refresh]);
  const reload = () => setRefresh((previous) => previous + 1);
  return { items, setItems, text, setText, error, setError, busy, setBusy, base, reload };
}

type CommentState = ReturnType<typeof useComments>;
type ThreadProps = { thread: CommentState; props: CommentProps };
async function changeComment({ thread, props }: ThreadProps, remove?: PostComment) {
  const { base, items, busy, setItems, setError, text, setText, setBusy } = thread;
  if (busy || !items || (!remove && !text.trim())) return;
  setBusy(true);
  setError("");
  try {
    if (remove) {
      await plazaRequest<void>(postAction(base, remove.id), "DELETE");
      setItems(items.filter((item) => item.id !== remove.id));
      props.onCount(items.length - 1);
      return;
    }
    const comment = await plazaRequest<PostComment>(base, "POST", { body: text.trim() });
    setItems([...items, comment]);
    props.onCount(items.length + 1);
    setText("");
  } catch (failure) {
    // 删评论时的不可见也可能只是另一位管理者先删了这条评论。
    if (removed(failure)) return remove ? thread.reload() : props.onRemove();
    if (uncertain(failure)) {
      setItems(null);
      return setError("没有收到确认，请先刷新评论，核对后再决定是否重试。");
    }
    setError(errorText(failure));
  } finally {
    setBusy(false);
  }
}

function CommentList({ thread, props }: ThreadProps) {
  const { items } = thread;
  return (
    <ul>
      {items?.map((comment) => (
        <li key={comment.id}>
          <img
            className="pz-avatar"
            src="/avatars/default-circle.png"
            width={30}
            height={30}
            alt=""
          />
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
              disabled={thread.busy}
              onClick={() => void changeComment({ thread, props }, comment)}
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
  const { text, setText, busy } = thread;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void changeComment({ thread, props });
      }}
    >
      <label className="pz-sr" htmlFor={`pz-c-${post.id}`}>
        写评论
      </label>
      <input
        id={`pz-c-${post.id}`}
        value={text}
        disabled={busy}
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
      {items === null && !error && (
        <CloudState className="pz-note" compact>
          正在打开评论…
        </CloudState>
      )}
      {items?.length === 0 && (
        <CloudState className="pz-note" compact>
          还没有评论，来说第一句。
        </CloudState>
      )}
      <CommentList thread={thread} props={props} />
      {items && <Reply thread={thread} props={props} />}
      {error && (
        <CloudState className="pz-error" compact role="alert">
          {error}
          <button type="button" className="pz-link" onClick={thread.reload}>
            刷新评论
          </button>
        </CloudState>
      )}
    </div>
  );
}
