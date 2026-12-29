"use client";

import { useEffect, useId, useState } from "react";
import { ProfilePage, type ContactChannel, type LiveContact } from "@jiaoji/blocks";
import type { ProfileData } from "@jiaoji/schema";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { reviewVisible } from "../lib/visible-review";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { PaperSize } from "./paper-size";
import "./paper.css";
import "./paper-layout.css";
import "./paper-sections.css";
import "./paper-mobile.css";

// 同一窗口可能同时打开草稿、别人的主页和导出预览，锚点只在当前说明书内查找。
function openSection(event: React.MouseEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
    return;
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
  if (!link || !link.hash) return;
  const root = event.currentTarget;
  const target = root.querySelector<HTMLElement>(`#${CSS.escape(link.hash.slice(1))}`);
  if (!target) return;
  event.preventDefault();
  link.closest("details")?.removeAttribute("open");
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
}

/** 这些内容在打开详情时分别核对，不能写回画像或推荐数据。 */
export interface EventPaperProps {
  eventId?: string;
  eventNeeds?: readonly string[];
  channels?: ContactChannel[];
  liveContact?: LiveContact;
}

// 休闲局的单屏名片会省略兴趣和作品。打开全文、预览或存长图时一律按说明书展示。
export function ProfilePaper({
  profile,
  channels,
  liveContact,
  eventId,
  eventNeeds,
}: EventPaperProps & { profile: ProfileData }) {
  const rootId = useId();
  const sameEvent = eventId && (profile.scope === "global" || profile.scope === "event:" + eventId);
  const view = profile.meta.view;
  const eventReader = sameEvent && (view === "event" || view === "owner" || view === "connected");
  const showChannels = view && view !== "anyone" && (!eventId || eventReader);
  return (
    <div
      className="profile-paper"
      data-live-contact={liveContact ? "" : undefined}
      onClick={openSection}
    >
      <div className="profile-document">
        <ProfilePage
          profile={profile}
          channels={showChannels ? channels : undefined}
          liveContact={liveContact}
          eventNeeds={eventReader ? (eventNeeds ?? []) : undefined}
          chrome={!eventId}
          mode="embedded"
          rootId={rootId}
          template="manual"
        />
        <PaperSize rootId={rootId} />
      </div>
    </div>
  );
}

type PageState =
  | { status: "loading" | "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; profile: ProfileData };

export function usePublishedProfile(handle?: string | null, version = "", live = false) {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([handle, version, attempt]);
  const [result, setResult] = useState<{ key: string; page: PageState }>();
  useEffect(() => {
    if (!handle) return;
    return reviewVisible({
      once: !live,
      read: (signal) =>
        api<{ profile: ProfileData }>(
          `/profiles/${encodeURIComponent(handle)}/page`,
          "GET",
          undefined,
          AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        ),
      accept({ profile }) {
        setResult({ key, page: { status: "ready", profile } });
        return live;
      },
      conceal: () => setResult(undefined),
      fail(e) {
        const page: PageState =
          e instanceof ApiFailure && e.code === "not_found"
            ? { status: "missing" }
            : { status: "error", message: errorText(e) };
        setResult({ key, page });
      },
    });
  }, [handle, key, live]);
  const page: PageState = !handle
    ? { status: "missing" }
    : result?.key === key
      ? result.page
      : { status: "loading" };
  return { page, retry: () => setAttempt((a) => a + 1) };
}

export function PublishedPaper({
  source,
  ...props
}: EventPaperProps & { source: ReturnType<typeof usePublishedProfile> }) {
  const { page, retry } = source;
  if (page.status === "ready") return <ProfilePaper profile={page.profile} {...props} />;
  return (
    <div className="paper-state" role="status">
      {page.status === "error" ? (
        <>
          {page.message} <button onClick={retry}>重试</button>
        </>
      ) : page.status === "loading" ? (
        "正在加载画像…"
      ) : (
        "暂时没有可查看的画像"
      )}
    </div>
  );
}
