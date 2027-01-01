"use client";

/**
 * 广场与相册只向本场开放，主办方可以发公告。
 * 关闭成员发帖时，仍保留评论、点赞和举报。
 */
import { CloudState, PropIcon, blockProp } from "@jiaoji/web-kit/sky";
import type { EventPost, PostKind, PostPage } from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { Lightbox } from "./lightbox";
import { ReportHistory } from "./moderation";
import {
  instancePath,
  mergePosts,
  plazaRequest,
  postsPath,
  removed,
  type Filter,
} from "./plaza-api";
import { usePlazaRefresh } from "./plaza-refresh";
import { PostCard } from "./post-card";
import { PostDetail } from "./post-detail";
import { PostEditor } from "./post-editor";
import "./plaza-surface.css";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "announcement", label: "公告" },
  { id: "mine", label: "我的" },
];
const EMPTY_TEXT: Record<Filter, [string, string]> = {
  all: ["广场还没有人说话", "打个招呼，聊一聊现场见闻，或者分享一张照片。"],
  announcement: ["还没有公告", "这里显示主办方在广场发布的公告。站内通知请到活动主页查看。"],
  mine: ["你还没发过帖子", "你在这场活动里发过的帖子会出现在这里。"],
};

type Editor = { post?: EventPost; kind?: PostKind } | null;

type PlazaProps = {
  eventId: string;
  instanceId?: string;
  organizer: boolean;
  /** 本次访问者是否能发布普通帖子。 */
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

function clearPage(view: PlazaState, error?: string) {
  view.setItems([]);
  view.setCursor(null);
  view.setError(error ?? "");
  view.setState(error ? "error" : "loading");
}

function usePostPage(eventId: string, view: PlazaState, instanceId?: string) {
  const { setItems, setCursor, setState, filter, setMore } = view;
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (which: Filter, from?: string) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setMore(!!from);
      if (!from) clearPage(view);
      try {
        const path = instancePath(postsPath(eventId, which, from), instanceId);
        const page = await plazaRequest<PostPage>(path, "GET", undefined, controller.signal);
        if (controller.signal.aborted) return;
        setItems((current) => mergePosts(from ? current : [], page.items));
        setCursor(page.next_cursor);
        setState("ready");
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (removed(failure)) {
          view.setEditor(null);
          view.setDetailId(null);
          view.setViewing({ images: [], index: 0 });
        }
        clearPage(view, errorText(failure));
      } finally {
        if (!controller.signal.aborted) setMore(false);
      }
    },
    [eventId, instanceId],
  );

  useEffect(() => {
    void load(filter);
    return () => request.current?.abort();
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

function postActions({ setItems, setState, filter, setFilter, setDetailId }: PlazaState) {
  const replace = (post: EventPost) =>
    setItems((current) =>
      mergePosts(
        [],
        current.map((item) => (item.id === post.id ? post : item)),
      ),
    );
  function remove(id: string) {
    setDetailId(null);
    setItems((current) => current.filter((item) => item.id !== id));
  }

  function saved(post: EventPost, created: boolean) {
    if (!created) return replace(post);
    if (filter === "announcement" && post.kind !== "announcement") return setFilter("all");
    setItems((current) =>
      mergePosts(
        [post],
        current.filter((item) => item.id !== post.id),
      ),
    );
    setState("ready");
  }
  return { replace, remove, saved };
}

function usePlaza(eventId: string, instanceId?: string) {
  const view = usePlazaState();
  const load = usePostPage(eventId, view, instanceId);
  usePlazaRefresh(eventId, (accountChanged) => {
    if (accountChanged) view.setEditor(null);
    view.setDetailId(null);
    view.setViewing({ images: [], index: 0 });
    void load(view.filter);
  });
  useMenuDismissal();
  return { ...view, ...postActions(view), load, eventId, instanceId };
}

type Feed = ReturnType<typeof usePlaza>;
type ToolbarProps = { feed: Feed; canPost: boolean };
function Toolbar({ feed, canPost, organizer }: ToolbarProps & { organizer: boolean }) {
  const { filter, setFilter, setEditor } = feed;
  const announce = filter === "announcement" && organizer;
  return (
    <div className="pz-toolbar">
      <PropIcon name={blockProp("plaza")} className="pz-channel sky-float" />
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
        {canPost && feed.state === "ready" && (
          <button
            type="button"
            className="ev-primary pz-new sky-press"
            onClick={() => setEditor({ kind: announce ? "announcement" : "post" })}
          >
            {announce ? "发公告" : "发帖"}
          </button>
        )}
      </div>
      <div className="pz-context">
        <span>
          {canPost
            ? "仅本场可见，图文不用于 AI 推荐。"
            : "仅主办方能发帖和上传图片。你可以评论、点赞。"}
        </span>
        <ReportHistory instanceId={feed.instanceId} eventId={feed.eventId} />
      </div>
    </div>
  );
}

function FeedStatus({ feed, canPost }: ToolbarProps) {
  const { filter, state, error, load, items } = feed;
  const [emptyTitle, emptyText] = EMPTY_TEXT[filter];
  return (
    <>
      {state === "loading" && (
        <CloudState className="pz-note" role="status">
          正在打开广场…
        </CloudState>
      )}
      {state === "error" && (
        <CloudState className="pz-note" role="alert">
          {error}{" "}
          <button type="button" className="pz-link" onClick={() => void load(filter)}>
            重试
          </button>
        </CloudState>
      )}
      {state === "ready" && items.length === 0 && (
        <CloudState className="pz-empty">
          <h3>{emptyTitle}</h3>
          <p>{!canPost && filter === "all" ? "主办方在广场发布的帖子会出现在这里。" : emptyText}</p>
        </CloudState>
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
            instanceId={feed.instanceId}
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
  const { cursor, more, load, filter } = feed;
  return (
    <>
      {cursor && (
        <button
          type="button"
          className="ev-ghost pz-more"
          disabled={more}
          onClick={() => void load(filter, cursor)}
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
          instanceId={feed.instanceId}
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

function PlazaContent({ eventId, instanceId, organizer, canPost }: PlazaProps) {
  const feed = usePlaza(eventId, instanceId);
  const { editor, setEditor, saved, viewing, setViewing } = feed;
  return (
    <div className="pz">
      <Toolbar feed={feed} canPost={canPost} organizer={organizer} />
      <div className="pz-feed">
        <FeedStatus feed={feed} canPost={canPost} />
        <PostList feed={feed} />
        <OlderPosts feed={feed} />
      </div>
      {editor && (
        <PostEditor
          eventId={eventId}
          instanceId={feed.instanceId}
          organizer={organizer}
          kind={editor.kind}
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

export function Plaza(props: PlazaProps) {
  return (
    <PlazaContent
      key={[props.eventId, props.instanceId, props.organizer, props.canPost].join("/")}
      {...props}
    />
  );
}
