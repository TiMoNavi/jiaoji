"use client";
import { navigateTo } from "@jiaoji/web-kit/lib/navigation";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { AppShell } from "../app-shell";
import { SMALL_DEFAULT_AVATAR } from "../../lib/me";
import { goLogin, landingFor, useSession } from "../../lib/session";
import { workspaceEvent, type AssistantSelection } from "./workspace-event";
import { api } from "@jiaoji/api-client";
import { useNavigation } from "./shell-nav";
import { OrganizerCountContext } from "./organizer-count";
import { LogoutNotice } from "./logout-notice";
import type { EventSummary } from "@jiaoji/schema";

export { LogoutNotice };

/**
 * 导航只有一个侧栏（手机上是抽屉），不做顶部栏和底部栏，结构跟 AI 工具一致，从上到下：
 * - “画像”和“找人”各是一块（两件事，不并在一起）；
 * - “活动”：全部活动、办一场活动；再往下一条横线，隔开正在进行或最近要去的那场活动（一张高一点的彩色卡片），其余活动是普通行；
 * - 每个模块聊过的对话（对话历史）挂在自己那一行下面，缩进的小字，点一条回到当时那段；
 * - 底部是“我”：点头像进个人主页。
 * 官网首页点左上角的“交集”。
 */
export type ShellPage = "chat" | "find" | "events" | "me" | "inbox";
type Progress = { done: number; total: number };
type Props = {
  current: ShellPage;
  interview?: { event: EventSummary | null; progress?: Progress };
  assistant?: AssistantSelection;
  /** 账号还没读到时先显示的名字 */
  userName?: string;
  /** 点侧栏里的“我”：看自己的画像 */
  onProfile?: () => void;
  /** 右侧面板；活动页没有 */
  panel?: ReactNode;
  panelTitle?: string;
  headerTitle?: string;
  children: ReactNode;
};

/** usePathname 要在 Suspense 里读，单独放一个小组件把路径交出来 */
function PathWatcher({ onPath }: { onPath: (path: string) => void }) {
  const path = usePathname();
  useEffect(() => onPath(path), [path, onPath]);
  return null;
}

function percentage({ done, total }: Progress) {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

function useViewer(props: Props) {
  const { userName, interview } = props;
  const router = useRouter();
  const { session } = useSession();
  useEffect(() => {
    if (session.state === "anonymous") goLogin();
  }, [session.state]);
  const account = session.state === "signed-in" ? session.account : null;
  const events = session.state === "signed-in" ? session.events : null;
  const event = workspaceEvent(session, props);
  const [progress, setProgress] = useState<number>();
  useEffect(() => {
    if (!account || interview) return;
    const owner = new AbortController();
    api<{
      checklist: Progress;
      profile_progress?: Progress;
    }>(
      "/me/profile/draft",
      "GET",
      undefined,
      AbortSignal.any([owner.signal, AbortSignal.timeout(15000)]),
    )
      .then(({ checklist, profile_progress }) => {
        if (!owner.signal.aborted) setProgress(percentage(profile_progress ?? checklist));
      })
      .catch(() => {
        if (!owner.signal.aborted) setProgress(undefined);
      });
    return () => owner.abort();
  }, [account, interview]);
  const actualProfileProgress = interview?.progress ? percentage(interview.progress) : progress;
  const name = account?.display_name ?? userName ?? "";
  return { account, events, event, session, name, actualProfileProgress, router };
}

function useLayout() {
  // 笔记本宽度下右侧面板默认收起，避免挤压主要内容
  const [wide, setWide] = useState<boolean | null>(null);
  const [published, setPublished] = useState<boolean | null>(null);
  const [profileStatusLoaded, setProfileStatusLoaded] = useState(false);
  const [path, setPath] = useState("");
  const [avatarVersion, setAvatarVersion] = useState("");
  useAvatar({ setWide, setProfileStatusLoaded, setAvatarVersion, setPublished });
  return { wide, published, profileStatusLoaded, path, avatarVersion, setPath };
}

type AvatarUpdates = {
  setWide: (wide: boolean) => void;
  setProfileStatusLoaded: (loaded: boolean) => void;
  setAvatarVersion: (version: string) => void;
  setPublished: (published: boolean | null) => void;
};
function useAvatar({
  setWide,
  setProfileStatusLoaded,
  setAvatarVersion,
  setPublished,
}: AvatarUpdates) {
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
  }, [setWide, setProfileStatusLoaded, setAvatarVersion, setPublished]);
}

type Viewer = ReturnType<typeof useViewer>;
type Layout = ReturnType<typeof useLayout>;
function userInfo({ name, account, event }: Viewer, { avatarVersion }: Layout) {
  return {
    name,
    avatar: account?.handle
      ? avatarVersion
        ? `/api/avatars/${encodeURIComponent(account.handle)}?v=${avatarVersion}`
        : SMALL_DEFAULT_AVATAR
      : undefined,
    email: event ? `${event.title}${event.role === "organizer" ? "主办方" : "参与者"}` : "交集用户",
  };
}

function statusLabel({ profileStatusLoaded, published }: Layout, actualProfileProgress?: number) {
  return !profileStatusLoaded
    ? "主页状态读取中"
    : published === null
      ? "主页状态暂不可用"
      : actualProfileProgress !== undefined
        ? `通用清单 ${actualProfileProgress}% · ${published ? "已发布" : "未发布"}`
        : published
          ? "主页已发布"
          : "主页未发布";
}
function SidebarDetails({
  viewer,
  layout,
  empty,
}: {
  viewer: Viewer;
  layout: Layout;
  empty: boolean;
}) {
  const { name, session, router, account, actualProfileProgress } = viewer;
  return (
    <div className="tp-side">
      {/* 还没有任何活动：直接在这里输入邀请码；有活动的话它们已经列在“活动”下面了 */}
      {session.state === "signed-in" && empty && <SideJoin />}
      {/* 点头像和名字进个人主页；画像页里想直接看自己的画像，用页面上的按钮 */}
      <button
        type="button"
        className="tp-side-me"
        onClick={() => navigateTo(router, "/me")}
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
          <Face name={name} handle={account?.handle ?? null} defaultAvatar={SMALL_DEFAULT_AVATAR} />
        </span>
        <span>
          <b>{name}</b>
          <small>{statusLabel(layout, actualProfileProgress)}</small>
        </span>
        <ChevronRight aria-hidden />
      </button>
    </div>
  );
}

/** AffectUI 的 App Shell：左侧栏、中间对话、右侧可拖宽的面板。手机上两边自动收起。 */
export function Shell(props: Props) {
  const { current, panel, panelTitle, headerTitle, children } = props;
  const layout = useLayout();
  const viewer = useViewer(props);
  const { router, events, account, event } = viewer;
  const { wide, path, setPath } = layout;
  const navigation = useNavigation({
    router,
    events,
    event,
    scope: account?.id ?? null,
    current,
    path,
  });
  return (
    <div className="tp-app">
      <LogoutNotice />
      <Suspense fallback={null}>
        <PathWatcher onPath={setPath} />
      </Suspense>
      {/* 有右侧面板的页面要先量屏宽决定面板开不开；没有面板的（活动页）直接渲染，预渲染时也有内容 */}
      {(wide !== null || !panel) && (
        <Workspace
          current={current}
          panel={panel}
          panelTitle={panelTitle}
          headerTitle={headerTitle}
          viewer={{ ...viewer, event: navigation.event }}
          layout={layout}
          navigation={navigation}
        >
          {children}
        </Workspace>
      )}
    </div>
  );
}

function defaultTitle(current: ShellPage) {
  if (current === "chat") return "聊出我的画像";
  if (current === "find") return "活动助手";
  return "交集";
}

type WorkspaceProps = Props & {
  viewer: Viewer;
  layout: Layout;
  navigation: ReturnType<typeof useNavigation>;
};
function Workspace(props: WorkspaceProps) {
  const { current, children, panel, panelTitle, headerTitle, viewer, layout, navigation } = props;
  const { event } = viewer;
  const empty = navigation.listed.length === 0 && current !== "find";
  const { wide } = layout;
  const { go, menu, groups, activeLabel } = navigation;
  return (
    <AppShell
      workspace="交集"
      workspaceMeta={
        event?.title ??
        (current === "chat" ? "通用访谈" : current === "find" ? "活动助手" : "我的工作区")
      }
      workspaceActions={menu}
      accountActions={menu}
      user={userInfo(viewer, layout)}
      nav={[]}
      projects={[]}
      groups={groups}
      active={activeLabel}
      onNavigate={go}
      sideCards={false}
      sidebarWidth={{ default: 252 }}
      sideExtra={<SidebarDetails viewer={viewer} layout={layout} empty={empty} />}
      panel={panel}
      panelTitle={panelTitle}
      header={{ title: headerTitle ?? defaultTitle(current) }}
      panelWidth={{ default: 420, min: 320, max: 620 }}
      defaultPanelOpen={!!panel && current !== "find" && !!wide}
    >
      <OrganizerCountContext.Provider value={navigation.report}>
        {children}
      </OrganizerCountContext.Provider>
    </AppShell>
  );
}

type FaceProps = { name: string; handle: string | null; size?: number; defaultAvatar?: string };

/** 头像优先使用个人主页上传的照片，按圆形头像裁切。 */
export function Face({ name, handle, size, defaultAvatar }: FaceProps) {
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
    // 头像由接口按版本返回，直接使用原图。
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
      src={defaultAvatar ?? "/avatars/default-circle.png"}
      alt={`${name || "用户"}的默认头像`}
      style={style}
    />
  );
}

/** 侧栏和活动列表只负责打开邀请，报名、答题和名单核验均由该场页面处理。 */
export function useInvitationCode() {
  const [code, setCode] = useState("");
  const path = landingFor("/events", code);
  const valid = path.startsWith("/e/");
  const message = code.length >= 6 && !valid ? "请核对主办方提供的 6 到 8 位邀请码" : "";
  function open(event: React.FormEvent) {
    event.preventDefault();
    if (valid) window.location.assign(path);
  }
  const change = (value: string) => setCode(value.trim().toUpperCase());
  return { open, code, change, message, valid };
}

function SideJoin() {
  const { open, code, change, message, valid } = useInvitationCode();
  return (
    <form className="tp-side-event tp-side-join" onSubmit={open}>
      <b>用邀请码查看活动</b>
      <span className="tp-side-join-row">
        <input
          value={code}
          onChange={(event) => change(event.target.value)}
          placeholder="输入邀请码"
          aria-label="活动邀请码"
          aria-invalid={!!message}
          autoCapitalize="characters"
        />
        <button type="submit" disabled={!valid}>
          查看
        </button>
      </span>
      {message && <small role="status">{message}</small>}
    </form>
  );
}
