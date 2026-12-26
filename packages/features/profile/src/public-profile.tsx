"use client";

import { useEffect, useState } from "react";
import type { ContactChannel } from "@jiaoji/blocks";
import type { PublicProfile, ProfileData } from "@jiaoji/schema";
import { PublishedPaper, type usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";

/** 联系方式面板：只用本人设了、这位访客看得到的（服务端已筛过），不进画像数据 */
function channelsOf(profile: PublicProfile | null): ContactChannel[] {
  return (profile?.contacts ?? []).map((contact, i) => ({
    id: `c${i}`,
    kind: contact.kind === "wechat_id" ? "wechat" : contact.kind,
    label: contact.label,
    value: contact.value,
  }));
}

type Snapshot = {
  home: PublicProfile | null;
  page: ReturnType<typeof usePublishedProfile>["page"];
};

// 摘要和正文由不同服务返回。撤回或重新发布发生在两次读取之间时，丢弃整组内容。
async function readSnapshot(id: string, signal: AbortSignal): Promise<Snapshot> {
  const base = `/profiles/${encodeURIComponent(id)}`;
  try {
    const [home, { profile }] = await Promise.all([
      api<PublicProfile>(base, "GET", undefined, signal),
      api<{ profile: ProfileData }>(base + "/page", "GET", undefined, signal),
    ]);
    if (
      !home.published_at ||
      !profile.meta.updatedAt ||
      Date.parse(home.published_at) !== Date.parse(profile.meta.updatedAt)
    ) {
      return { home: null, page: { status: "error", message: "画像刚刚更新，请重新加载" } };
    }
    return { home, page: { status: "ready", profile } };
  } catch (error) {
    const missing = error instanceof ApiFailure && error.code === "not_found";
    return {
      home: null,
      page: missing ? { status: "missing" } : { status: "error", message: errorText(error) },
    };
  }
}

function usePublicProfile(id: string) {
  const [attempt, retry] = useState(0);
  const key = JSON.stringify([id, attempt]);
  const [loaded, setLoaded] = useState<Snapshot & { url: string; key: string }>();
  useEffect(() => {
    if (id === "me") {
      window.location.replace("/me");
      return;
    }
    const controller = new AbortController();
    const url = new URL("/p/" + encodeURIComponent(id), window.location.origin).href;
    void readSnapshot(id, controller.signal).then((result) => {
      if (!controller.signal.aborted) setLoaded({ ...result, url, key });
    });
    return () => controller.abort();
  }, [id, key]);
  const current = loaded?.key === key ? loaded : null;
  const page: Snapshot["page"] = current?.page ?? { status: "loading" };
  return {
    home: current?.home ?? null,
    url: current?.url ?? "",
    source: { page, retry: () => retry((n) => n + 1) },
  };
}

/** 分享链接打开的主页：/p/{主页地址}。内容是本人发布过的画像，名字、头像和联系方式现读，联系方式按本人设的受众给 */
export function PublicProfileView({ id }: { id: string }) {
  const { home, url, source } = usePublicProfile(id);
  return (
    <main className="paper-public">
      <div>
        <header className="paper-toolbar">
          <strong>{home?.display_name}</strong>
          {home?.public_page && source.page.status === "ready" && url && (
            <CopyButton value={url} label="复制链接" />
          )}
          <a href={home?.is_owner ? "/chat" : "/start"}>
            {home?.is_owner ? "编辑我的画像" : "制作我的画像"}
          </a>
        </header>
        <PublishedPaper source={source} channels={channelsOf(home)} />
      </div>
    </main>
  );
}
