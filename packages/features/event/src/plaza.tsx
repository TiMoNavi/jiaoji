"use client";

/**
 * 活动广场：本场成员和主办方发图文帖、公告，评论、点赞；主办方可以置顶和删帖，作者可以编辑自己的帖子。
 * - 浏览：置顶在前、新帖在前；可以只看公告或只看我发的；长帖收起，点开看详情。
 * - 发帖和编辑在弹层里（post-editor.tsx），详情也是弹层（post-detail.tsx）。
 * 帖子里不允许联系方式（后端会拒绝并说明原因）。
 */
import type { EventPost, PostPage } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { Lightbox } from "./lightbox";
import { PostCard } from "./post-card";
import { PostDetail } from "./post-detail";
import { PostEditor } from "./post-editor";

type Filter = "all" | "announcement" | "mine";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "announcement", label: "公告" },
  { id: "mine", label: "我的" },
];
const EMPTY_TEXT: Record<Filter, [string, string]> = {
  all: [
    "广场还没有人说话",
    "来发第一条吧：打个招呼，说说你想认识什么样的人，或者晒一张现场的照片。",
  ],
  announcement: ["还没有公告", "主办方发的通知会出现在这里。"],
  mine: ["你还没发过帖子", "点右上角的“发帖”，说点什么吧。"],
};

type Editor = { post?: EventPost } | null;

type PlazaProps = {
  eventId: string;
  organizer: boolean;
  /** 主办方设成“只有主办方能发帖”时，成员为 false：能看、评论、点赞，不能发 */
  canPost: boolean;
};

function usePlazaState() {
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<EventPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [editor, setEditor] = useState<Editor>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ images: string[]; index: number }>({
    images: [],
    index: 0,
  });
  return {
    filter,
    setFilter,
    items,
    setItems,
    cursor,
    setCursor,
    state,
    setState,
    error,
    setError,
    more,
    setMore,
    editor,
    setEditor,
    detailId,
    setDetailId,
    viewing,
    setViewing,
  };
}

type PlazaState = ReturnType<typeof usePlazaState>;
function usePostPage(
  eventId: string,
  { setItems, setCursor, setState, setError, filter }: PlazaState,
) {
  const load = useCallback(
    async (which: Filter, from?: string) => {
      const query = new URLSearchParams();
      if (from) query.set("cursor", from);
      if (which === "announcement") query.set("kind", "announcement");
      if (which === "mine") query.set("mine", "1");
      try {
        const page = await api<PostPage>(
          `/events/${eventId}/posts${query.size ? `?${query}` : ""}`,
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
    setState("loading");
    void load(filter);
  }, [load, filter]);
  return load;
}

function useMenuDismissal() {
  // 点菜单外面就收起所有打开的“⋯”菜单
  useEffect(() => {
    const close = (event: MouseEvent) => {
      document.querySelectorAll<HTMLDetailsElement>(".pz-menu[open]").forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.removeAttribute("open");
      });
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
}

function postActions({ setItems, setState, filter }: PlazaState) {
  const byPinned = (list: EventPost[]) =>
    [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const replace = (post: EventPost) =>
    // 置顶或取消置顶后，置顶的排最前；其余保持原来的顺序（排序是稳定的）
    setItems((current) => byPinned(current.map((item) => (item.id === post.id ? post : item))));
  const remove = (id: string) => setItems((current) => current.filter((item) => item.id !== id));

  function saved(post: EventPost, created: boolean) {
    if (!created) return replace(post);
    // 新帖放在置顶的后面、其余的最前面；当前筛选看不到它时就不插入
    const visible =
      filter === "all" || (filter === "announcement" ? post.kind === "announcement" : true);
    if (visible) {
      setItems((current) => {
        const pinned = current.filter((item) => item.pinned);
        return [...pinned, post, ...current.filter((item) => !item.pinned)];
      });
      setState("ready");
    }
  }
  return { replace, remove, saved };
}

function usePlaza(eventId: string) {
  const view = usePlazaState();
  const load = usePostPage(eventId, view);
  useMenuDismissal();
  return { ...view, ...postActions(view), load, eventId };
}

type Feed = ReturnType<typeof usePlaza>;
type ToolbarProps = { feed: Feed; canPost: boolean };
function Toolbar({ feed, canPost }: ToolbarProps) {
  const { filter, setFilter, setEditor } = feed;
  return (
    <div className="pz-bar">
      <div className="pz-filters" role="group" aria-label="筛选">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {canPost ? (
        <button type="button" className="ev-primary pz-new" onClick={() => setEditor({})}>
          发帖
        </button>
      ) : (
        <span className="pz-readonly">只有主办方能发帖</span>
      )}
    </div>
  );
}

function FeedStatus({ feed, canPost }: ToolbarProps) {
  const { filter, setEditor, state, error, load, items } = feed;
  const [emptyTitle, emptyText] = EMPTY_TEXT[filter];
  return (
    <>
      {state === "loading" && <p className="pz-note">正在打开广场…</p>}
      {state === "error" && (
        <p className="pz-note" role="alert">
          {error}{" "}
          <button type="button" className="pz-link" onClick={() => void load(filter)}>
            重试
          </button>
        </p>
      )}
      {state === "ready" && items.length === 0 && (
        <div className="pz-empty">
          <b aria-hidden="true">💬</b>
          <h3>{emptyTitle}</h3>
          <p>{emptyText}</p>
          {filter === "all" && canPost && (
            <button type="button" className="ev-primary" onClick={() => setEditor({})}>
              发第一条
            </button>
          )}
        </div>
      )}
    </>
  );
}

function PostList({ feed }: { feed: Feed }) {
  const { items, eventId, replace, remove, setEditor, setDetailId, setViewing } = feed;
  return (
    <ul className="pz-list">
      {items.map((post) => (
        <li key={post.id}>
          <PostCard
            eventId={eventId}
            post={post}
            onChange={replace}
            onRemove={() => remove(post.id)}
            onEdit={() => setEditor({ post })}
            onOpen={() => setDetailId(post.id)}
            onView={(images, index) => setViewing({ images, index })}
          />
        </li>
      ))}
    </ul>
  );
}

function OlderPosts({ feed }: { feed: Feed }) {
  const { cursor, more, load, setMore, filter } = feed;
  return (
    <>
      {cursor && (
        <button
          type="button"
          className="ev-ghost pz-more"
          disabled={more}
          onClick={async () => {
            setMore(true);
            await load(filter, cursor);
            setMore(false);
          }}
        >
          {more ? "正在加载…" : "看更早的"}
        </button>
      )}
    </>
  );
}

function OpenPost({ feed }: { feed: Feed }) {
  const { items, detailId, eventId, replace, remove, setEditor, setViewing, setDetailId } = feed;
  const detail = items.find((item) => item.id === detailId) ?? null;
  return (
    <>
      {detail && (
        <PostDetail
          eventId={eventId}
          post={detail}
          onChange={replace}
          onRemove={() => remove(detail.id)}
          onEdit={() => setEditor({ post: detail })}
          onView={(images, index) => setViewing({ images, index })}
          onClose={() => setDetailId(null)}
        />
      )}
    </>
  );
}

export function Plaza({ eventId, organizer, canPost }: PlazaProps) {
  const feed = usePlaza(eventId);
  const { editor, setEditor, saved, viewing, setViewing } = feed;
  return (
    <div className="pz">
      <Toolbar feed={feed} canPost={canPost} />
      <FeedStatus feed={feed} canPost={canPost} />
      <PostList feed={feed} />
      <OlderPosts feed={feed} />
      {editor && (
        <PostEditor
          eventId={eventId}
          organizer={organizer}
          post={editor.post}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      <OpenPost feed={feed} />
      <Lightbox
        images={viewing.images}
        index={viewing.index}
        onIndex={(index) => setViewing((current) => ({ ...current, index }))}
        onClose={() => setViewing({ images: [], index: 0 })}
      />
    </div>
  );
}
