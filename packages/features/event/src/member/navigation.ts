import {
  BLOCKS,
  findBlock,
  type BlockKey,
  type MemberHome,
  type NotificationTarget,
} from "@jiaoji/schema";
import { useEffect, useState } from "react";
import type { HomeDestination } from "./types";
import { assistantOpen, earlyReview, peopleOpen, profileOpen } from "./access";
import { moduleFor, noticeFor, slotFor, visibleSlot, widgetOpen } from "./entries";

const panels = {
  news: "全部通知",
  intro: "活动详情",
  info: "活动详情",
  registration: "我的报名",
  announcement: "主办方公告",
  materials: "活动资料",
  recap: "活动回顾",
  members: "参加者",
  live: "现场",
  ...(Object.fromEntries(
    BLOCKS.filter((block) => block.pages.includes("member")).map((block) => [
      block.kind,
      block.home.panelTitle ?? block.label,
    ]),
  ) as Record<BlockKey, string>),
} satisfies Partial<Record<HomeDestination, string>>;
export type Panel = keyof typeof panels;
type Location = { panel: Panel | null; search: string };
function isPanel(key: string): key is Panel {
  return Object.hasOwn(panels, key);
}
function here(): Location {
  const hash = location.hash.slice(1);
  const key = hash === "people" ? "members" : hash === "about" ? "intro" : hash;
  return { panel: isPanel(key) ? key : null, search: location.search };
}
export function titleFor(home: MemberHome, key: Panel, id?: string) {
  if (!id && home.slots.filter((slot) => slot.kind === key && visibleSlot(slot)).length > 1)
    return panels[key];
  return slotFor(home, key, id)?.label ?? panels[key];
}

export function panelTitle(home: MemberHome, key: Panel, search = "") {
  const params = new URLSearchParams(search);
  // 板块内可以切换实例，外层标题不能沿用最初点击的名称。
  const id = params.get("activity") ?? undefined;
  const fixed = params.get("poster") === "1" || findBlock(key)?.engine === "widget";
  if (!fixed && id && !slotFor(home, key, id)) return panels[key];
  return titleFor(home, key, fixed ? id : undefined);
}

export function external(home: MemberHome, target: HomeDestination, grantId?: string) {
  if (home.status === "cancelled") return null;
  const id = home.event_id;
  if ((target === "profile" && !profileOpen(home)) || (target === "recommend" && !peopleOpen(home)))
    return null;
  if (target === "manage") return `/organizer/${id}`;
  if (target === "reports") return `/organizer/${id}#event-report`;
  if (target === "ask") return assistantOpen(home) ? `/find?event=${id}` : null;
  if (target === "profile")
    return home.profile.action === "page" ? `/me?event=${id}` : `/chat?event=${id}`;
  const messages = `/inbox?event_id=${id}`;
  if (target === "connections" || (target === "recommend" && earlyReview(home)))
    return messages + "&tab=contacts";
  if (target === "inbox")
    return grantId ? messages + "&grant_id=" + encodeURIComponent(grantId) : messages;
  if (target !== "recommend") return null;
  const { state } = home.recommend;
  const via = home.recommend.via === "talk" ? "discover" : home.recommend.via;
  if (state === "locked" && !profileOpen(home)) return "/me";
  if (state === "locked") return `/chat?from=find&event=${id}&via=${via}`;
  return `/discover?event=${id}&via=${via}`;
}

function retryNeeded(home: MemberHome, key: HomeDestination) {
  if (key === "recommend") return home.recommend.action === "retry";
  if (key === "profile") return home.profile.action === "retry";
  return key === "retry";
}

/** 同页跳转要清掉上一次的活动、对象、海报和申请标记。 */
export function panelPath(
  href: string,
  panel: Panel | null,
  notice?: NotificationTarget,
  instanceId?: string,
) {
  const url = new URL(href);
  const params = url.searchParams;
  for (const key of ["activity", "target", "poster", "notice", "notice_event", "notice_version"])
    params.delete(key);
  if (notice) {
    params.set("notice", notice.kind);
    params.set("notice_event", notice.event_id);
    params.set("notice_version", String(notice.version));
    const key =
      notice.kind === "activity_update" ? "activity" : (noticeFor(notice.kind)?.param ?? "target");
    params.set(key, notice.target_id);
    if (notice.instance_id && panel && findBlock(panel)?.engine === "widget")
      params.set("activity", notice.instance_id);
  } else if (panel && instanceId && findBlock(panel)) params.set("activity", instanceId);
  url.hash = panel ?? "";
  return url.pathname + url.search + url.hash;
}

function useLocation() {
  const [place, setPlace] = useState<Location>({ panel: null, search: "" });
  useEffect(() => {
    const sync = () => setPlace(here());
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  return { place, setPlace };
}

export function useNavigation(home: MemberHome | null, refresh: () => void) {
  const { place, setPlace } = useLocation();
  const [overlay, setOverlay] = useState<{ kind: BlockKey; id?: string }>();
  useEffect(() => setOverlay(undefined), [place]);
  function open(key: HomeDestination, id?: string, notice?: NotificationTarget) {
    if (!home || retryNeeded(home, key)) return refresh();
    const block = findBlock(key);
    if (block && moduleFor(key)?.dialog && widgetOpen(home, key, id))
      return setOverlay({ kind: block.kind, id: id ?? slotFor(home, key)?.instance_id });
    const path = external(home, key, id);
    if (path) return window.location.assign(path);
    if (!isPanel(key)) return;
    const next = panelPath(location.href, key, notice, id);
    if (next !== location.pathname + location.search + location.hash)
      history.pushState(history.state, "", next);
    setPlace(here());
  }
  function back() {
    if (place.panel) {
      history.replaceState(history.state, "", panelPath(location.href, null));
      setPlace(here());
      refresh();
    }
    window.scrollTo(0, 0);
  }
  const dialog =
    home && overlay && widgetOpen(home, overlay.kind, overlay.id) ? overlay : undefined;
  return { ...place, open, back, dialog, close: () => setOverlay(undefined) };
}
