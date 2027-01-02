"use client";
import { navigateTo } from "@jiaoji/web-kit/lib/navigation";
import { useState, useEffect, useMemo } from "react";
import type { useRouter } from "next/navigation";
import {
  BubbleChatIcon,
  Calendar03Icon,
  DashboardSquare02Icon,
  Home01Icon,
  Logout01Icon,
  PencilEdit02Icon,
  UserIcon,
  UserMultiple02Icon,
  UserSearch01Icon,
  Mail01Icon,
} from "@hugeicons/core-free-icons";
import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { currentEvent, eventPhase, isLive, useLogout } from "../../lib/session";
import {
  HISTORY_EVENT,
  MODULE_PATH,
  OPEN_EVENT,
  deleteThread,
  scopedHistory,
  openThread,
  type ThreadMeta,
} from "../../lib/threads";
import { describeTime } from "../../event/format";
import { useSidebarEvents } from "./organizer-count";
import type { ShellPage } from "./shell";

const ALL_EVENTS = "全部活动";
const HOST_CREATE = "办一场活动";
const FIXED: Record<string, string> = {
  我的画像: "/chat",
  找人: "/find",
  [ALL_EVENTS]: "/events",
  [HOST_CREATE]: "/organizer/new",
  收件箱: "/inbox",
};
const HISTORY_SHOWN = 3;
const MODULE_ICON = {
  profile: BubbleChatIcon,
  people: UserSearch01Icon,
  event: PencilEdit02Icon,
} as const;
/** 侧栏里最多列出的具体活动，其余在“全部活动”里 */
const MAX_LISTED = 6;
type Router = ReturnType<typeof useRouter>;
type Listed = ReturnType<typeof listEvents>;
type OpenThreads = Record<string, string>;

// 侧栏里的具体活动：没结束的、我主办的草稿；名字重了就加序号，标签要唯一
function listEvents(events: MyEvents | null, selected?: string) {
  if (!events)
    return [] as {
      label: string;
      href: string;
      mine: boolean;
      id: string;
      code: string | null;
      ev: EventSummary;
    }[];
  const open = [...events.organized, ...events.joined].filter(
    (e) =>
      (e.status === "draft" && e.role === "organizer") ||
      (e.status === "published" &&
        eventPhase(e) !== "ended" &&
        (e.state === "active" || e.role === "organizer")),
  );
  const time = (v: string | null) => (v ? Date.parse(v) : Infinity);
  open.sort(
    (a, b) =>
      Number(b.id === selected) - Number(a.id === selected) ||
      Number(eventPhase(b) === "live") - Number(eventPhase(a) === "live") ||
      time(a.starts_at) - time(b.starts_at),
  );
  const seen = new Map<string, number>();
  return open.slice(0, MAX_LISTED).map((e) => {
    const base = (e.title || "未命名活动") + (e.status === "draft" ? "（草稿）" : "");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return {
      label: n > 1 ? `${base} ${n}` : base,
      href: e.role === "organizer" ? `/organizer/${e.id}` : `/e/${e.code}`,
      mine: e.role === "organizer",
      id: e.id,
      code: e.code,
      ev: e,
    };
  });
}

// 对话历史：本机存的，换账号、聊完一轮、从历史里换了一段都重读
function useHistory(scope: string | null, eventId?: string) {
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof scopedHistory>>>();
  useEffect(() => {
    if (!scope) return;
    let active: AbortController | undefined;
    const refresh = () => {
      active?.abort();
      const owner = (active = new AbortController());
      void scopedHistory(scope, eventId, HISTORY_SHOWN, owner.signal).then((result) => {
        if (!owner.signal.aborted) setSaved(result);
      });
    };
    refresh();
    window.addEventListener(HISTORY_EVENT, refresh);
    window.addEventListener(OPEN_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      active?.abort();
      window.removeEventListener(HISTORY_EVENT, refresh);
      window.removeEventListener(OPEN_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [scope, eventId]);
  return saved?.scope === scope && saved.eventId === eventId ? saved : { history: [], openId: {} };
}

// 每个模块自己的历史，挂在自己那一行下面（各最多 3 条）；标签要唯一（和别的行、别的对话重名时加序号）
function usePast(history: ThreadMeta[], listed: Listed) {
  return useMemo(() => {
    const taken = new Set<string>([...Object.keys(FIXED), ...listed.map((x) => x.label)]);
    return history.flatMap((meta, i, all) => {
      if (all.slice(0, i).filter((x) => x.module === meta.module).length >= HISTORY_SHOWN)
        return [];
      let label = meta.title;
      for (let n = 2; taken.has(label); n++) label = `${meta.title} ${n}`;
      taken.add(label);
      return [{ label, meta }];
    });
  }, [history, listed]);
}

type Destinations = {
  past: ReturnType<typeof usePast>;
  scope: string | null;
  router: Router;
  openId: OpenThreads;
  listed: Listed;
};

function historyPath(meta: ThreadMeta) {
  if (meta.module !== "profile") return MODULE_PATH[meta.module];
  if (
    window.location.pathname === "/chat" &&
    (new URLSearchParams(window.location.search).get("event") ?? undefined) === meta.eventId
  )
    return "/chat" + window.location.search;
  return meta.eventId ? "/chat?event=" + meta.eventId : "/chat";
}

function historyItems({ past, scope, router, openId }: Destinations) {
  return (module: ThreadMeta["module"]) =>
    past
      .filter((x) => x.meta.module === module)
      .map((x) => ({
        label: x.label,
        icon: MODULE_ICON[module],
        sub: true,
        onDelete: () => {
          if (scope && window.confirm(`删除这段对话“${x.label}”？`)) {
            deleteThread(scope, x.meta.id, x.meta.eventId);
            // 办活动的对话页监听 OPEN_EVENT。只删除记录时不能把正在填表的人带走。
            if (module !== "event" && x.meta.id === openId[module])
              navigateTo(router, historyPath(x.meta));
          }
        },
      }));
}

function navigate({ router, listed, past, scope }: Destinations, findPath: string) {
  return (label: string) => {
    const fixed = label === "找人" ? findPath : FIXED[label];
    if (fixed) {
      // 办活动页独立挂载自己的工作台，和当前 (app) 路由不共用同一段布局。
      // 用整页跳转避免 Next 客户端软导航跨布局组时落入 not-found 边界。
      if (label === HOST_CREATE) return window.location.assign(fixed);
      return navigateTo(router, fixed);
    }
    const item = listed.find((x) => x.label === label);
    if (item) return navigateTo(router, item.href);
    const old = past.find((x) => x.label === label);
    if (old && scope) {
      if (!openThread(scope, old.meta)) return;
      const path = historyPath(old.meta);
      if (old.meta.module !== "event") return navigateTo(router, path);
      if (window.location.pathname !== path) window.location.assign(path);
      return;
    }
    if (label === "回首页") navigateTo(router, "/");
    else if (label === "个人主页") navigateTo(router, "/me");
  };
}

// 高亮哪一项：对话页亮正在聊的那一段（在历史里的话），否则亮模块自己；活动相关页看路径落在哪个活动上
function activePage(current: ShellPage, path: string, { past, listed, openId }: Destinations) {
  if (current === "inbox") return "收件箱";
  const module = current === "chat" ? "profile" : current === "find" ? "people" : null;
  if (module) {
    const here = past.find((x) => x.meta.module === module && x.meta.id === openId[module]);
    return here?.label ?? (current === "chat" ? "我的画像" : "找人");
  }
  if (current === "me") return undefined;
  if (path === "/organizer/new" || path === "/organizer/new/form") return HOST_CREATE;
  if (path === MODULE_PATH.event) {
    const here = past.find((x) => x.meta.module === "event" && x.meta.id === openId.event);
    return here?.label ?? HOST_CREATE;
  }
  const hit = listed.find(
    (x) => path === `/organizer/${x.id}` || (x.code && path === `/e/${x.code}`),
  );
  return hit?.label ?? ALL_EVENTS;
}

function userMenu(
  router: Router,
  go: ReturnType<typeof navigate>,
  signOut: ReturnType<typeof useLogout>,
) {
  return [
    { label: "个人主页", icon: UserIcon, onSelect: () => go("个人主页") },
    { label: "全部活动", icon: Calendar03Icon, onSelect: () => go(ALL_EVENTS) },
    {
      label: "重新填资料",
      icon: UserSearch01Icon,
      onSelect: () => navigateTo(router, "/start?edit=1"),
    },
    { label: "官网首页", icon: Home01Icon, onSelect: () => go("回首页") },
    {
      label: signOut.pending ? "正在退出…" : "退出登录",
      icon: Logout01Icon,
      disabled: signOut.pending,
      onSelect: signOut.leave,
    },
  ];
}

function kicker(e: EventSummary) {
  if (isLive(e)) return "进行中";
  if (e.state === "pending") return "等待主办方通过";
  if (e.time_pending) return "报名中 · 时间待定";
  return e.starts_at ? `${describeTime(e.starts_at, null).date}开始` : "已报名";
}
// 正在进行或最近要去的那场活动，单独成一张卡片；其余活动是普通行
function eventGroups(event: EventSummary | null, listed: Listed) {
  const feature = event ? listed.find((x) => x.id === event.id) : undefined;
  return listed.length > 0
    ? [
        {
          label: "",
          items: [
            ...(feature
              ? [
                  {
                    label: feature.label,
                    icon: Calendar03Icon,
                    feature: {
                      kicker: kicker(feature.ev),
                      meta: `${feature.mine ? `${feature.ev.member_count} 人报名` : "已报名"} · ${feature.mine ? "我主办" : "我参加"}`,
                      live: isLive(feature.ev),
                    },
                  },
                ]
              : []),
            ...listed
              .filter((x) => x !== feature)
              .map((x) => ({
                label: x.label,
                icon: x.mine ? DashboardSquare02Icon : UserMultiple02Icon,
              })),
          ],
        },
      ]
    : [];
}

function navGroups(event: EventSummary | null, destinations: Destinations) {
  const under = historyItems(destinations);
  return [
    { label: "消息", items: [{ label: "收件箱", icon: Mail01Icon }] },
    { label: "画像", items: [{ label: "我的画像", icon: BubbleChatIcon }, ...under("profile")] },
    { label: "找人", items: [{ label: "找人", icon: UserSearch01Icon }, ...under("people")] },
    {
      label: "活动",
      items: [
        { label: ALL_EVENTS, icon: Calendar03Icon },
        { label: HOST_CREATE, icon: PencilEdit02Icon },
        ...under("event"),
      ],
    },
    ...eventGroups(event, destinations.listed),
  ];
}

type SidebarContext = {
  router: Router;
  events: MyEvents | null;
  event: EventSummary | null;
  scope: string | null;
  current: ShellPage;
  path: string;
};
export function useNavigation({
  router,
  events: source,
  event: originalEvent,
  scope,
  current,
  path,
}: SidebarContext) {
  const { events, changedTiming, report } = useSidebarEvents(source, scope);
  const reselect = current === "events" && changedTiming && events !== null;
  const event = reselect ? currentEvent(events) : originalEvent;
  const selected = current === "find" || reselect ? event?.id : undefined;
  const listed = useMemo(() => listEvents(events, selected), [events, selected]);
  const { history, openId } = useHistory(scope, current === "chat" ? event?.id : undefined);
  const past = usePast(history, listed);
  const destinations = { past, scope, router, openId, listed };
  const findPath =
    current !== "find"
      ? "/find"
      : selected
        ? "/find?event=" + encodeURIComponent(selected)
        : "/events";
  const go = navigate(destinations, findPath);
  const signOut = useLogout();
  return {
    go,
    event,
    report,
    menu: userMenu(router, go, signOut),
    groups: navGroups(event, destinations),
    listed,
    activeLabel: activePage(current, path, destinations),
  };
}
