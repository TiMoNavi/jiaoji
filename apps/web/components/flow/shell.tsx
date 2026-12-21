"use client";

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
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
import { ChevronRight } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import type { EventSummary } from "@jiaoji/schema";
import { currentEvent, eventPhase, goLogin, isLive, logout, useSession } from "@/lib/session";
import {
  HISTORY_EVENT,
  MODULE_PATH,
  OPEN_EVENT,
  deleteThread,
  listThreads,
  openThread,
  type ThreadMeta,
} from "@/lib/threads";
import { describeTime } from "@/src/modules/event/format";
import { api, errorText } from "@/src/modules/event/api";

/**
 * 导航只有一个侧栏（手机上是抽屉），不做顶部栏和底部栏，结构跟 AI 工具一致，从上到下：
 * - “画像”和“找人”各是一块（两件事，不并在一起）；
 * - “活动”：全部活动、办一场活动；再往下一条横线，隔开正在进行或最近要去的那场活动（一张高一点的彩色卡片），其余活动是普通行；
 * - 每个模块聊过的对话（对话历史）挂在自己那一行下面，缩进的小字，点一条回到当时那段；
 * - 底部是“我”：点头像进个人主页。
 * 官网首页点左上角的“交集”。
 */
export type ShellPage = "chat" | "find" | "events" | "me" | "inbox";

const ALL_EVENTS = "全部活动";
const HOST_CHAT = "办一场活动";
const FIXED: Record<string, string> = {
  我的画像: "/chat",
  找人: "/find",
  [ALL_EVENTS]: "/events",
  [HOST_CHAT]: "/organizer/new",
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

type Props = {
  current: ShellPage;
  /** 账号还没读到时先显示的名字 */
  userName?: string;
  /** 点侧栏里的“我”：看自己的画像 */
  onProfile?: () => void;
  /** 右侧面板；活动页没有 */
  panel?: ReactNode;
  panelTitle?: string;
  children: ReactNode;
};

/** usePathname 要在 Suspense 里读，单独放一个小组件把路径交出来 */
function PathWatcher({ onPath }: { onPath: (path: string) => void }) {
  const path = usePathname();
  useEffect(() => onPath(path), [path, onPath]);
  return null;
}

/** AffectUI 的 App Shell：左侧栏、中间对话、右侧可拖宽的面板。手机上两边自动收起。 */
export function Shell({ current, userName, panel, panelTitle, children }: Props) {
  const router = useRouter();
  // 笔记本宽度下右侧面板默认收起，避免挤压主要内容
  const [wide, setWide] = useState<boolean | null>(null);
  const [published, setPublished] = useState<boolean | null>(null);
  const [profileStatusLoaded, setProfileStatusLoaded] = useState(false);
  const [path, setPath] = useState("");
  const [avatarVersion, setAvatarVersion] = useState("");
  const { session } = useSession();
  // 产品页要登录；画像和找人的内容仍是脚本（画像服务、推荐由别的任务接）
  useEffect(() => {
    if (session.state === "anonymous") goLogin();
  }, [session.state]);
  const account = session.state === "signed-in" ? session.account : null;
  const events = session.state === "signed-in" ? session.events : null;
  const event = events ? currentEvent(events) : null;
  const [actualProfileProgress, setActualProfileProgress] = useState<number>();
  useEffect(() => {
    if (!account) return;
    api<{
      checklist: { done: number; total: number };
      profile_progress?: { done: number; total: number };
    }>("/me/profile/draft")
      .then(({ checklist, profile_progress }) => {
        const { done, total } = profile_progress ?? checklist;
        setActualProfileProgress(total > 0 ? Math.round((done / total) * 100) : 0);
      })
      .catch(() => {});
  }, [account]);
  const name = account?.display_name ?? userName ?? "";
  useEffect(() => {
    setWide(window.innerWidth > 1280);
    const refreshAvatar = () => {
      setProfileStatusLoaded(false);
      setAvatarVersion(localStorage.getItem("jiaoji-avatar-v") ?? "");
      api<{ avatar_version: number | null; profile_published_at: string | null }>("/me")
        .then((home) => {
          const version = home.avatar_version ? String(home.avatar_version) : "";
          setAvatarVersion(version);
          setPublished(home.profile_published_at !== null);
          setProfileStatusLoaded(true);
          if (version) localStorage.setItem("jiaoji-avatar-v", version);
          else localStorage.removeItem("jiaoji-avatar-v");
        })
        .catch(() => {
          setPublished(null);
          setProfileStatusLoaded(true);
        });
    };
    refreshAvatar();
    window.addEventListener("jiaoji-avatar", refreshAvatar);
    const onStorage = (event: StorageEvent) => {
      if (event.key === "jiaoji-avatar-v") refreshAvatar();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("jiaoji-avatar", refreshAvatar);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // 侧栏里的具体活动：没结束的、我主办的草稿；名字重了就加序号，标签要唯一
  const listed = useMemo(() => {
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
  }, [events]);

  // 对话历史：本机存的，换账号、聊完一轮、从历史里换了一段都重读
  const scope = account?.id ?? null;
  const [history, setHistory] = useState<ThreadMeta[]>([]);
  const [openId, setOpenId] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!scope) return;
    const refresh = () => {
      setHistory(listThreads(scope));
      const ids: Record<string, string> = {};
      for (const module of ["profile", "people", "event"]) {
        try {
          ids[module] =
            JSON.parse(localStorage.getItem(`jiaoji-agent:${module}:${scope}`) ?? "null")
              ?.conversationId ?? "";
        } catch {
          ids[module] = "";
        }
      }
      setOpenId(ids);
    };
    refresh();
    window.addEventListener(HISTORY_EVENT, refresh);
    window.addEventListener(OPEN_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(HISTORY_EVENT, refresh);
      window.removeEventListener(OPEN_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [scope]);
  // 每个模块自己的历史，挂在自己那一行下面（各最多 3 条）；标签要唯一（和别的行、别的对话重名时加序号）
  const past = useMemo(() => {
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
  const under = (module: ThreadMeta["module"]) =>
    past
      .filter((x) => x.meta.module === module)
      .map((x) => ({
        label: x.label,
        icon: MODULE_ICON[module],
        sub: true,
        onDelete: () => {
          if (scope && window.confirm(`删除这段对话“${x.label}”？`)) {
            deleteThread(scope, x.meta.id);
            if (x.meta.id === openId[module]) router.push(MODULE_PATH[module]);
          }
        },
      }));

  const go = (label: string) => {
    const fixed = FIXED[label];
    if (fixed) {
      // 办活动页独立挂载自己的工作台，和当前 (app) 路由不共用同一段布局。
      // 用整页跳转避免 Next 客户端软导航跨布局组时落入 not-found 边界。
      if (label === HOST_CHAT) return window.location.assign(fixed);
      return router.push(fixed);
    }
    const item = listed.find((x) => x.label === label);
    if (item) return router.push(item.href);
    const old = past.find((x) => x.label === label);
    if (old && scope) {
      if (openThread(scope, old.meta)) router.push(MODULE_PATH[old.meta.module]);
      return;
    }
    if (label === "回首页") router.push("/");
    else if (label === "个人主页") router.push("/me");
  };

  // 高亮哪一项：对话页亮正在聊的那一段（在历史里的话），否则亮模块自己；活动相关页看路径落在哪个活动上
  const activeLabel = (() => {
    if (current === "inbox") return "收件箱";
    const module = current === "chat" ? "profile" : current === "find" ? "people" : null;
    if (module) {
      const here = past.find((x) => x.meta.module === module && x.meta.id === openId[module]);
      return here?.label ?? (current === "chat" ? "我的画像" : "找人");
    }
    if (current === "me") return undefined;
    if (path.startsWith("/organizer/new")) {
      const here = past.find((x) => x.meta.module === "event" && x.meta.id === openId.event);
      return here?.label ?? HOST_CHAT;
    }
    const hit = listed.find(
      (x) => path === `/organizer/${x.id}` || (x.code && path === `/e/${x.code}`),
    );
    return hit?.label ?? ALL_EVENTS;
  })();

  const menu = [
    { label: "个人主页", icon: UserIcon, onSelect: () => go("个人主页") },
    { label: "全部活动", icon: Calendar03Icon, onSelect: () => go(ALL_EVENTS) },
    {
      label: "重新填资料",
      icon: UserSearch01Icon,
      onSelect: () => router.push("/start?edit=1"),
    },
    { label: "官网首页", icon: Home01Icon, onSelect: () => go("回首页") },
    { label: "退出登录", icon: Logout01Icon, onSelect: () => void logout() },
  ];

  // 正在进行或最近要去的那场活动，单独成一张卡片；其余活动是普通行
  const feature = event ? listed.find((x) => x.id === event.id) : undefined;
  const kicker = (e: EventSummary) =>
    isLive(e)
      ? "进行中"
      : e.state === "pending"
        ? "等待主办方通过"
        : e.starts_at
          ? `${describeTime(e.starts_at, null).date}开始`
          : "已报名";
  const groups = [
    { label: "消息", items: [{ label: "收件箱", icon: Mail01Icon }] },
    { label: "画像", items: [{ label: "我的画像", icon: BubbleChatIcon }, ...under("profile")] },
    { label: "找人", items: [{ label: "找人", icon: UserSearch01Icon }, ...under("people")] },
    {
      label: "活动",
      items: [
        { label: ALL_EVENTS, icon: Calendar03Icon },
        { label: HOST_CHAT, icon: PencilEdit02Icon },
        ...under("event"),
      ],
    },
    ...(listed.length > 0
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
      : []),
  ];

  return (
    <div className="tp-app">
      <Suspense fallback={null}>
        <PathWatcher onPath={setPath} />
      </Suspense>
      {/* 有右侧面板的页面要先量屏宽决定面板开不开；没有面板的（活动页）直接渲染，预渲染时也有内容 */}
      {(wide !== null || !panel) && (
        <AppShell
          workspace="交集"
          workspaceMeta={event?.title ?? "还没加入活动"}
          workspaceActions={menu}
          accountActions={menu}
          user={{
            name,
            avatar: account?.handle
              ? avatarVersion
                ? `/api/avatars/${encodeURIComponent(account.handle)}?v=${avatarVersion}`
                : "/avatars/default-circle.png"
              : undefined,
            email: event
              ? `${event.title}${event.role === "organizer" ? "主办方" : "参与者"}`
              : "交集用户",
          }}
          nav={[]}
          projects={[]}
          groups={groups}
          active={activeLabel}
          onNavigate={go}
          sideCards={false}
          sidebarWidth={{ default: 252 }}
          sideExtra={
            <div className="tp-side">
              {/* 还没有任何活动：直接在这里输入邀请码；有活动的话它们已经列在“活动”下面了 */}
              {session.state === "signed-in" && listed.length === 0 && <SideJoin />}
              {/* 点头像和名字进个人主页；画像页里想直接看自己的画像，用页面上的按钮 */}
              <button
                type="button"
                className="tp-side-me"
                onClick={() => router.push("/me")}
                aria-label="打开个人主页"
              >
                <span
                  className="tp-ring"
                  style={
                    {
                      "--p": actualProfileProgress ?? 0,
                    } as React.CSSProperties
                  }
                >
                  <Face name={name} handle={account?.handle ?? null} />
                </span>
                <span>
                  <b>{name}</b>
                  <small>
                    {!profileStatusLoaded
                      ? "主页状态读取中"
                      : published === null
                        ? "主页状态暂不可用"
                        : actualProfileProgress !== undefined
                          ? `通用清单 ${actualProfileProgress}% · ${published ? "已发布" : "未发布"}`
                          : published
                            ? "主页已发布"
                            : "主页未发布"}
                  </small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            </div>
          }
          panel={panel}
          panelTitle={panelTitle}
          header={{
            title: current === "chat" ? "聊出我的画像" : current === "find" ? "帮我找人" : "交集",
          }}
          panelWidth={{ default: 420, min: 320, max: 620 }}
          defaultPanelOpen={!!panel && current !== "find" && !!wide}
        >
          {children}
        </AppShell>
      )}
    </div>
  );
}

/** 头像优先使用个人主页上传的照片，按圆形头像裁切。 */
export function Face({
  name,
  handle,
  size,
}: {
  name: string;
  handle: string | null;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState("");
  useEffect(() => {
    setVersion(localStorage.getItem("jiaoji-avatar-v") ?? "");
    setFailed(false);
    const refresh = () => {
      setVersion(localStorage.getItem("jiaoji-avatar-v") ?? "");
      setFailed(false);
    };
    window.addEventListener("jiaoji-avatar", refresh);
    return () => window.removeEventListener("jiaoji-avatar", refresh);
  }, [handle]);
  const style = size ? { width: size, height: size } : undefined;
  if (handle && version && !failed)
    // åç imgï¼头像是接口返回的小图，不走 Next 图片优化
    return (
      <img
        className="tp-photo"
        src={`/api/avatars/${encodeURIComponent(handle)}${version ? `?v=${version}` : ""}`}
        alt=""
        style={style}
        onError={() => setFailed(true)}
      />
    );
  return (
    <img
      className="tp-photo"
      src="/avatars/default-circle.png"
      alt={`${name || "用户"}的默认头像`}
      style={style}
    />
  );
}

/** 还没加入任何活动：在侧栏直接输入邀请码加入（本人点击） */
function SideJoin() {
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function join(event: React.FormEvent) {
    event.preventDefault();
    const value = code.trim().toUpperCase();
    if (!value) return;
    setBusy(true);
    setMessage("");
    try {
      const { state } = await api<{ state: string }>(
        `/invites/${encodeURIComponent(value)}/join`,
        "POST",
      );
      if (state === "pending") setMessage("申请已提交，等主办方通过");
      else window.location.reload();
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="tp-side-event tp-side-join" onSubmit={join}>
      <b>还没加入活动</b>
      <span className="tp-side-join-row">
        <input
          value={code}
          onChange={(e) =>
            setCode(
              e.target.value
                .toUpperCase()
                .replace(/[^0-9A-Z]/g, "")
                .slice(0, 8),
            )
          }
          placeholder="输入邀请码"
          aria-label="活动邀请码"
          autoCapitalize="characters"
        />
        <button type="submit" disabled={busy || !code.trim()}>
          加入
        </button>
      </span>
      {message && <small role="status">{message}</small>}
    </form>
  );
}
