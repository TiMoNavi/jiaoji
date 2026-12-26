"use client";

import { useEffect, useState } from "react";
import type { ContactChannel } from "@jiaoji/blocks";
import type { PublicProfile } from "@jiaoji/schema";
import { PublishedPaper, usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { api } from "@jiaoji/api-client";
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

function usePublicProfile(id: string) {
  const [home, setHome] = useState<PublicProfile | null>(null);
  const [url, setUrl] = useState("");
  const source = usePublishedProfile(id === "me" ? null : id);
  useEffect(() => {
    if (id === "me") {
      window.location.replace("/me");
      return;
    }
    setUrl(window.location.href);
    const controller = new AbortController();
    api<PublicProfile>(
      `/profiles/${encodeURIComponent(id)}`,
      "GET",
      undefined,
      controller.signal,
    ).then(setHome, () => {});
    return () => controller.abort();
  }, [id]);
  return { home, url, source };
}

/** 分享链接打开的主页：/p/{主页地址}。内容是本人发布过的画像，名字、头像和联系方式现读，联系方式按本人设的受众给 */
export function PublicProfileView({ id }: { id: string }) {
  const { home, url, source } = usePublicProfile(id);
  return (
    <main className="paper-public">
      <div>
        <header className="paper-toolbar">
          <strong>
            {home?.display_name ??
              (source.page.status === "ready" && source.page.profile.owner.displayName)}{" "}
          </strong>
          {home?.public_page && source.page.status === "ready" && url && (
            <CopyButton value={url} label="复制链接" />
          )}
          <a href={home?.is_owner ? "/chat" : "/start"}>
            {home?.is_owner ? "编辑我的画像" : "制作我的画像"}
          </a>
        </header>
        <PublishedPaper source={source} channels={channelsOf(home)} />
        {source.page.status === "missing" &&
          home?.contacts.map((c, i) => (
            <p className="paper-toolbar" key={i}>
              {c.label || c.kind} {c.value}
            </p>
          ))}
      </div>
    </main>
  );
}
