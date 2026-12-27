import type { MemberHome, NotificationTarget } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import type { HomeDestination } from "./types";
import { earlyReview } from "./access";

const panels = {
  news: "全部通知",
  intro: "活动详情",
  info: "活动详情",
  registration: "我的报名",
  announcement: "主办方公告",
  materials: "活动资料",
  recap: "活动回顾",
  feedback: "活动反馈",
  members: "参加者",
  live: "现场",
  album: "相册",
  plaza: "广场",
  schedule: "日程",
  team: "组队",
  board: "作品",
  contest: "比赛",
  tasks: "打卡",
  lottery: "抽奖",
  checkin: "签到",
} satisfies Partial<Record<HomeDestination, string>>;
export type Panel = keyof typeof panels;

function isPanel(key: string): key is Panel {
  return Object.hasOwn(panels, key);
}

function readHash() {
  const hash = location.hash.slice(1);
  if (hash === "people") return "members";
  if (hash === "about") return "intro";
  return isPanel(hash) ? hash : null;
}

export function titleFor(home: MemberHome, key: Panel) {
  return home.slots.find((slot) => slot.kind === key)?.label ?? panels[key];
}

export function external(home: MemberHome, target: HomeDestination, grantId?: string) {
  const id = home.event_id;
  if (target === "manage") return `/organizer/${id}`;
  if (target === "reports") return `/organizer/${id}#event-report`;
  if (target === "ask")
    return home.assistants?.activity && !home.ended ? `/find?event=${id}&mode=activity` : null;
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
  if (state === "locked") return `/chat?from=find&event=${id}&via=${via}`;
  return `/discover?event=${id}&via=${via}`;
}

function retryNeeded(home: MemberHome, key: HomeDestination) {
  if (key === "recommend") return home.recommend.action === "retry";
  if (key === "profile") return home.profile.action === "retry";
  return key === "retry";
}

/** 同一页面切换板块时，原链接里的板块、条目或申请不能跟到下一次。 */
export function panelPath(href: string, panel: Panel | null, notice?: NotificationTarget) {
  const url = new URL(href);
  const params = url.searchParams;
  for (const key of ["activity", "target", "notice", "notice_event", "notice_version"])
    params.delete(key);
  if (notice) {
    params.set("notice", notice.kind);
    params.set("notice_event", notice.event_id);
    params.set("notice_version", String(notice.version));
    params.set(notice.kind === "schedule" ? "activity" : "target", notice.target_id);
  }
  url.hash = panel ?? "";
  return url.pathname + url.search + url.hash;
}

export function useNavigation(home: MemberHome | null, refresh: () => void) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [ice, setIce] = useState(false);
  useEffect(() => {
    function sync() {
      setPanel(readHash());
      setIce(false);
    }
    sync();
    window.addEventListener("hashchange", sync);
    // 通知会同时变更查询参数和锚点，浏览器前进、后退可能只触发 popstate。
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  function open(key: HomeDestination, grantId?: string, notice?: NotificationTarget) {
    if (!home || retryNeeded(home, key)) return refresh();
    if (key === "icebreaker") return setIce(true);
    const path = external(home, key, grantId);
    if (path) return window.location.assign(path);
    if (!isPanel(key)) return;
    const next = panelPath(location.href, key, notice);
    if (next !== location.pathname + location.search + location.hash)
      history.pushState(history.state, "", next);
    setPanel(key);
    setIce(false);
  }
  function back() {
    if (panel) {
      history.replaceState(history.state, "", panelPath(location.href, null));
      setPanel(null);
      refresh();
    }
    window.scrollTo(0, 0);
  }
  return { panel, open, back, ice, closeIce: () => setIce(false) };
}
