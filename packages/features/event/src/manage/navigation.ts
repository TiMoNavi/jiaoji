import { useEffect, useState } from "react";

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

type Location = ReturnType<typeof destination> & { preserve?: boolean; returnHome?: boolean };
function useScroll(location: Location) {
  useEffect(() => {
    if (location.preserve) return;
    const frame = requestAnimationFrame(() => {
      if (document.querySelector(".console-sheet[open]")) return;
      const target =
        document.getElementById("event-" + location.anchor) ?? document.getElementById("event-top");
      if (target?.closest("dialog")) return;
      const root = document.getElementById("event-top");
      const body = root?.parentElement?.querySelector(".console-body");
      if (body && (location.anchor === tabs[location.tab].anchor || target === root))
        body.scrollTop = 0;
      const item = location.anchor === tabs[location.tab].anchor ? root : target;
      if (item !== root) item?.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [location]);
}
export function following(current: Location, hash: string): Location {
  const next = destination(hash);
  if (current.anchor === next.anchor) return current;
  const returnHome = current.tab === "home" && next.anchor.startsWith("change-");
  return { ...next, returnHome };
}

export function useDestination() {
  const [location, set] = useState<Location>(() => destination(window.location.hash));
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      set((current) => following(current, hash));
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
    const tab = location.returnHome ? "home" : location.tab;
    const url = "#event-" + (anchor ?? tabs[tab].anchor);
    window.history.replaceState(window.history.state, "", url);
    set({ ...destination(url), preserve: !anchor });
  }
  return { ...location, close };
}
