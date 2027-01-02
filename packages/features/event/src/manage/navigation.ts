import { useEffect, useRef, useState } from "react";

export const tabs = {
  home: { title: "首页", anchor: "overview" },
  people: { title: "报名的人", anchor: "members" },
  live: { title: "现场", anchor: "timeline" },
  settings: { title: "设置", anchor: "edit" },
} as const;
export type Tab = keyof typeof tabs;

const destinations: Record<Tab, readonly string[]> = {
  home: [
    "top",
    "now",
    "overview",
    "setup",
    "invite",
    "announcement",
    "recap",
    "code",
    "next",
    "reschedule",
    "home-duplicate",
    "home-end",
  ],
  people: ["members", "roster", "checkin-members"],
  live: ["timeline", "steps", "activities", "entries", "content"],
  settings: [
    "edit",
    "registration",
    "questions",
    "admins",
    "assistant",
    "visibility",
    "moderation",
    "report",
    "actions",
    "cancel",
    "duplicate",
    "delete",
    "end",
    "poster",
    "proposal",
  ],
};

export function destination(hash: string) {
  const anchor = hash.replace(/^#event-/, "");
  if (anchor.startsWith("activity-")) return { tab: "live" as const, anchor };
  if (anchor.startsWith("change-")) return { tab: "settings" as const, anchor };
  const tab = (Object.keys(tabs) as Tab[]).find((name) => destinations[name].includes(anchor));
  return tab ? { tab, anchor } : { tab: "home" as const, anchor: "overview" };
}

type Location = ReturnType<typeof destination> & {
  preserve?: boolean;
  returnTab?: Tab;
};

export function positionConsole(location: Location) {
  if (location.preserve || document.querySelector(".console-sheet[open]")) return;
  const body = document.querySelector(".console-body");
  if (!body) return;
  const target = document.getElementById("event-" + location.anchor);
  if (target?.closest("dialog")) return;
  // 大栏和独立详情从开头读，保留“返回”入口。只有栏内的旧链接才需要定位到具体项目。
  if (
    location.anchor === tabs[location.tab].anchor ||
    !target ||
    !body.contains(target) ||
    target.closest(".console-detail")
  ) {
    body.scrollTop = 0;
    return;
  }
  target.scrollIntoView({ block: "start", behavior: "instant" });
}

function useScroll(location: Location) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => positionConsole(location));
    return () => cancelAnimationFrame(frame);
  }, [location]);
}

function hasReturn({ tab, anchor }: Location) {
  if (anchor === tabs[tab].anchor || anchor.startsWith("activity-")) return false;
  return ![
    "top",
    "now",
    "setup",
    "checkin-members",
    "activities",
    "registration",
    "actions",
    "change-competition_entry",
  ].includes(anchor);
}

export function following(current: Location, hash: string, saved?: Tab): Location {
  const next = destination(hash);
  const origin = saved ?? current.returnTab ?? current.tab;
  if (current.anchor === next.anchor && origin === (current.returnTab ?? current.tab))
    return current;
  return hasReturn(next) && origin !== next.tab ? { ...next, returnTab: origin } : next;
}

export function useDestination() {
  const [location, set] = useState<Location>(() => destination(window.location.hash));
  // 每条历史记录的来处只在本页保留，不改动框架的 history.state 或可复制的链接。
  const origins = useRef(new WeakMap<NavigationHistoryEntry, Tab>());
  useEffect(() => {
    const entry = window.navigation?.currentEntry;
    if (
      entry &&
      hasReturn(location) &&
      destination(window.location.hash).anchor === location.anchor
    )
      origins.current.set(entry, location.returnTab ?? location.tab);
  }, [location]);
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      const entry = window.navigation?.currentEntry;
      const saved = entry ? origins.current.get(entry) : undefined;
      set((current) => following(current, hash, saved));
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  useScroll(location);
  function close(anchor?: string) {
    const tab = location.returnTab ?? location.tab;
    const url = "#event-" + (anchor ?? tabs[tab].anchor);
    window.history.replaceState(window.history.state, "", url);
    set({ ...destination(url), preserve: !anchor && !location.returnTab });
  }
  return { ...location, close };
}
