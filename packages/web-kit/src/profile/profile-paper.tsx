"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ProfilePage, type ContactChannel } from "@jiaoji/blocks";
import type { ProfileData } from "@jiaoji/schema";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import "./paper.css";

export function ProfilePaper({
  profile,
  channels,
}: {
  profile: ProfileData;
  channels?: ContactChannel[];
}) {
  const rootId = useId();
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = viewport.current!;
    const paper = frame.firstElementChild as HTMLElement;
    // zoom 改变排版时的字宽取整，窄屏应在编辑栏尺寸排版后才缩放。
    // 同时监听内容高度，图片加载和展开段落后更新滚动范围。
    const fit = () => {
      const scale = Math.min(1, frame.clientWidth / paper.offsetWidth);
      paper.style.transform = scale < 1 ? `scale(${scale})` : "";
      frame.style.height = scale < 1 ? `${Math.ceil(paper.offsetHeight * scale)}px` : "";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(paper);
    fit();
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={viewport} className="profile-paper">
      <div className="profile-document">
        <ProfilePage profile={profile} channels={channels} mode="embedded" rootId={rootId} />
      </div>
    </div>
  );
}

type PageState =
  | { status: "loading" | "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; profile: ProfileData };

export function usePublishedProfile(handle?: string | null, version = "") {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([handle, version, attempt]);
  const [result, setResult] = useState<{ key: string; page: PageState }>();
  useEffect(() => {
    if (!handle) return;
    const controller = new AbortController();
    const finish = (page: PageState) => {
      if (!controller.signal.aborted) setResult({ key, page });
    };
    api<{ profile: ProfileData }>(
      `/profiles/${encodeURIComponent(handle)}/page`,
      "GET",
      undefined,
      controller.signal,
    ).then(
      ({ profile }) => finish({ status: "ready", profile }),
      (e) =>
        finish(
          e instanceof ApiFailure && e.code === "not_found"
            ? { status: "missing" }
            : { status: "error", message: errorText(e) },
        ),
    );
    return () => controller.abort();
  }, [handle, key]);
  const page: PageState = !handle
    ? { status: "missing" }
    : result?.key === key
      ? result.page
      : { status: "loading" };
  return { page, retry: () => setAttempt((a) => a + 1) };
}

export function PublishedPaper({
  source,
  channels,
}: {
  source: ReturnType<typeof usePublishedProfile>;
  channels?: ContactChannel[];
}) {
  const { page, retry } = source;
  if (page.status === "ready") return <ProfilePaper profile={page.profile} channels={channels} />;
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
