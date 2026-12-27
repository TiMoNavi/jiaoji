import type { MemberHome } from "@jiaoji/schema";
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
  const { via, state } = home.recommend;
  if (state === "locked") return `/chat?from=find&event=${id}&via=${via}`;
  if (via === "talk") return `/find?event=${id}`;
  return `/discover?event=${id}&via=${via}`;
}

function retryNeeded(home: MemberHome, key: HomeDestination) {
  if (key === "recommend") return home.recommend.action === "retry";
  if (key === "profile") return home.profile.action === "retry";
  return key === "retry";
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
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function open(key: HomeDestination, grantId?: string) {
    if (!home || retryNeeded(home, key)) return refresh();
    if (key === "icebreaker") return setIce(true);
    const path = external(home, key, grantId);
    if (path) return window.location.assign(path);
    if (isPanel(key)) location.hash = key;
  }
  function back() {
    if (panel) {
      history.replaceState(history.state, "", location.pathname + location.search);
      setPanel(null);
      refresh();
    }
    window.scrollTo(0, 0);
  }
  return { panel, open, back, ice, closeIce: () => setIce(false) };
}
