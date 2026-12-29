"use client";

import { useEffect, useRef, useState } from "react";
import { ContactPaper, onAccountChange } from "@jiaoji/web-kit/contacts";
import type { PublicProfile, ProfileData } from "@jiaoji/schema";
import { PublishedPaper, type usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { api, ApiFailure, errorText, fetchVisitorPage } from "@jiaoji/api-client";
import { anonymousShare } from "./export/details";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { confirmPublication, publicationFor } from "./publication";
import { pagePreview, syncPreview } from "./public-preview";

type Snapshot = {
  home: Pick<PublicProfile, "public_page" | "is_owner"> | null;
  page: ReturnType<typeof usePublishedProfile>["page"];
};

type PageReply = { profile: ProfileData; viewer: string };
const unavailable = (): Snapshot => ({ home: null, page: { status: "missing" } });

async function memberSnapshot(
  base: string,
  profile: ProfileData,
  signal: AbortSignal,
): Promise<Snapshot> {
  const home = await api<PublicProfile>(base, "GET", undefined, signal);
  // 只用同一人的同次发布来判断能否分享。联系信息由文档单独复核。
  if (
    !home.published_at ||
    !profile.meta.updatedAt ||
    home.handle !== profile.owner.handle ||
    home.is_owner !== (profile.meta.view === "owner") ||
    Date.parse(home.published_at) !== Date.parse(profile.meta.updatedAt)
  )
    return { home: null, page: { status: "error", message: "画像刚刚更新，请重新加载" } };
  return {
    home: { is_owner: home.is_owner, public_page: home.public_page },
    page: { status: "ready", profile },
  };
}

async function readSnapshot(id: string, signal: AbortSignal): Promise<Snapshot> {
  const base = "/profiles/" + encodeURIComponent(id);
  try {
    // 扫码打开时即便已登录，也不读取好友资料或联系渠道。
    if (anonymousShare(window.location.search)) {
      const release = publicationFor(await fetchVisitorPage(id));
      return release?.profile.owner.handle === id && !signal.aborted
        ? { home: null, page: { status: "ready", profile: release.profile } }
        : unavailable();
    }
    const { profile, viewer } = await api<PageReply>(base + "/page", "GET", undefined, signal);
    if (
      profile.owner.handle !== id ||
      profile.meta.view !== viewer ||
      !profile.meta.publishedNo ||
      profile.meta.draftVersion !== undefined
    )
      return unavailable();
    if (viewer === "anyone") {
      const current = publicationFor(profile);
      return current
        ? { home: null, page: { status: "ready", profile: current.profile } }
        : unavailable();
    }
    if (!["member", "event", "connected", "owner"].includes(viewer)) return unavailable();
    return await memberSnapshot(base, profile, signal);
  } catch (error) {
    if (error instanceof ApiFailure && ["forbidden", "not_found"].includes(error.code))
      return unavailable();
    return { home: null, page: { status: "error", message: errorText(error) } };
  }
}

type Loaded = Snapshot & { url: string; key: string };

function initialSnapshot(
  key: string,
  id: string,
  profile?: ProfileData | null,
): Loaded | undefined {
  const release = publicationFor(profile);
  if (release?.profile.owner.handle === id)
    return { page: { status: "ready", profile: release.profile }, home: null, url: "", key };
  if (profile !== undefined) return { ...unavailable(), url: "", key };
}

function usePagePreview(current: Loaded | null, initial?: ProfileData | null) {
  const origin = useRef<string | null>(null);
  useEffect(() => {
    if (!origin.current) {
      const url = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content;
      origin.current = url ? new URL(url, location.origin).origin : location.origin;
    }
    if (!current || current.page.status !== "ready" || current.home?.public_page === false)
      return syncPreview(null);
    const release = pagePreview(current.page.profile, initial);
    syncPreview(release, origin.current);
  }, [current, initial]);
}

function landingAddress(id: string) {
  const target = new URL("/p/" + encodeURIComponent(id), window.location.origin);
  if (anonymousShare(window.location.search)) target.searchParams.set("view", "share");
  return target.href;
}

function usePublicProfile(id: string, initial?: ProfileData | null) {
  const [attempt, retry] = useState(0);
  const key = JSON.stringify([id, attempt]);
  const [loaded, setLoaded] = useState(() => initialSnapshot(key, id, initial));
  useEffect(() => {
    if (id === "me") {
      window.location.replace("/me");
      return;
    }
    const url = landingAddress(id);
    const stop = reviewVisible({
      read: (signal) => readSnapshot(id, AbortSignal.any([signal, AbortSignal.timeout(15_000)])),
      accept(result) {
        setLoaded({ ...result, url, key });
        return result.page.status === "ready";
      },
      conceal: () => setLoaded(undefined),
      fail: (error) =>
        setLoaded({ home: null, url, key, page: { status: "error", message: errorText(error) } }),
    });
    const refresh = () => {
      stop();
      syncPreview(null);
      retry((n) => n + 1);
    };
    const off = onAccountChange(refresh);
    return () => {
      stop();
      off();
    };
  }, [id, key]);
  const current = loaded?.key === key ? loaded : null;
  usePagePreview(current, initial);
  const page: Snapshot["page"] = current?.page ?? { status: "loading" };
  return {
    home: current?.home ?? null,
    url: current?.url ?? "",
    source: { page, retry: () => retry((n) => n + 1) },
  };
}

function CopyLink({ profile, retry }: { profile: ProfileData; retry: () => void }) {
  const [state, setState] = useState("复制链接");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const busy = state === "正在核对…";
  async function copy() {
    if (busy) return;
    setState("正在核对…");
    const { updatedAt, publishedNo } = profile.meta;
    const handle = profile.owner.handle;
    if (!handle || !updatedAt || !publishedNo) return retry();
    try {
      const release = await confirmPublication(
        publicationFor(profile) ?? { handle, updatedAt, publishedNo },
      );
      if (!active.current) return;
      if (!release) return retry();
      const suffix = anonymousShare(location.search) ? "?view=share" : "";
      await navigator.clipboard.writeText(location.origin + release.path + suffix);
      setState("已复制");
    } catch {
      setState("复制失败，请重试");
    }
  }
  return (
    <button type="button" className="ev-ghost" onClick={copy} disabled={busy}>
      {state}
    </button>
  );
}

/** 公开首屏与分享预览同版。访客不读账户摘要；已登录的读者按本人授权追加联系渠道。 */
export function PublicProfileView({ id, initial }: { id: string; initial?: ProfileData | null }) {
  const { home, url, source } = usePublicProfile(id, initial);
  return (
    <main className="paper-public">
      <div>
        <header className="paper-toolbar">
          <a href="/" className="paper-brand">
            交集
          </a>
          <strong>
            {source.page.status === "ready" ? source.page.profile.owner.displayName : null}
          </strong>
          {source.page.status === "ready" &&
            (home?.public_page || source.page.profile.meta.view === "anyone") &&
            url && <CopyLink profile={source.page.profile} retry={source.retry} />}
          <a href={home?.is_owner ? "/chat" : "/start"}>
            {home?.is_owner ? "编辑我的画像" : "制作我的画像"}
          </a>
        </header>
        {source.page.status === "ready" && url && !anonymousShare(new URL(url).search) ? (
          <ContactPaper profile={source.page.profile} surface={{ handle: id }} />
        ) : (
          <PublishedPaper source={source} />
        )}
      </div>
    </main>
  );
}
