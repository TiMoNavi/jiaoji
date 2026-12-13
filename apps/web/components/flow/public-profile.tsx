"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ProfilePage, type ContactChannel } from "@jiaoji/blocks";
import type { ProfileData as BlocksProfile, PublicProfile } from "@jiaoji/schema";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { everyone, type ProfileData } from "@/components/flow/profile-data";
import { ProfileView } from "@/components/flow/profile-view";
import { avatarUrl } from "@/lib/me";
import { api, ApiFailure } from "@/src/modules/event/api";
import { CopyButton } from "@/src/modules/event/copy-button";
import "@/src/modules/event/event.css";
import "@/src/modules/event/app.css";

type Snapshot = { role?: string; tags?: string[]; opening?: string; story?: { title: string; text: string }; offers?: string[]; seeking?: string; life?: string };

function toData(profile: PublicProfile): ProfileData {
  const snapshot = (profile.profile ?? {}) as Snapshot;
  return {
    id: profile.handle,
    name: profile.display_name,
    avatar: avatarUrl(profile.handle, profile.avatar_version),
    role: snapshot.role ?? "",
    tags: snapshot.tags ?? [],
    opening: snapshot.opening,
    story: snapshot.story,
    offers: snapshot.offers?.length ? snapshot.offers : undefined,
    seeking: snapshot.seeking,
    life: snapshot.life,
    contacts: profile.contacts,
  };
}

/** 联系方式面板：只用本人设了、这位访客看得到的（服务端已筛过），不进画像数据 */
function channelsOf(profile: PublicProfile | null): ContactChannel[] {
  return (profile?.contacts ?? []).map((contact, i) => ({
    id: `c${i}`,
    kind: contact.kind === "wechat_id" ? "wechat" : contact.kind,
    label: contact.label,
    value: contact.value,
  }));
}

/** 分享链接打开的主页：/p/{主页地址}。内容是本人发布过的画像，名字、头像和联系方式现读，联系方式按本人设的受众给 */
export function PublicProfileView({ id }: { id: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ profile: PublicProfile } | { demo: ProfileData } | "missing" | "loading">("loading");
  const [url, setUrl] = useState("");
  /** 本人发布过的积木画像（服务端已按访问者裁剪）；没有就退回旧的快照 */
  const [page, setPage] = useState<BlocksProfile | null>(null);
  /** 窄屏用只有正文栏的版式；宽屏是带顶栏和目录的整页（模板是按 1440 宽的画布等比缩放的） */
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    setUrl(window.location.href);
    if (id === "me") return router.replace("/me");
    api<{ profile: BlocksProfile }>(`/profiles/${encodeURIComponent(id)}/page`).then(
      (result) => setPage(result.profile),
      () => setPage(null),
    );
    api<PublicProfile>(`/profiles/${encodeURIComponent(id)}`).then(
      (profile) => setState({ profile }),
      (failure) => {
        const demo = everyone.find((p) => p.id === id);
        setState(demo ? { demo } : failure instanceof ApiFailure ? "missing" : "missing");
      },
    );
  }, [id, router]);

  if (state === "loading") return null;
  const profile = typeof state === "object" && "profile" in state ? state.profile : null;
  const data = profile ? toData(profile) : typeof state === "object" && "demo" in state ? state.demo : null;

  return (
    <main className="tp-full">
      <div className={page ? "tp-full-wide" : "tp-full-page"}>
        {data ? (
          <>
            {profile && !profile.profile && !page && (
              <p className="tp-private tp-unpublished">{profile.is_owner ? "你还没有发布画像，别人现在只能看到名字和头像。" : "TA 还没有发布画像。"}</p>
            )}
            {page ? (
              <ProfilePage profile={page} channels={channelsOf(profile)} mode={narrow ? "embedded" : "page"} />
            ) : (
            <ProfileView
              data={data}
              actions={
                <>
                  {profile?.is_owner ? (
                    <Link href="/me" className="tp-primary tp-link-button">编辑我的主页</Link>
                  ) : (
                    <Link href="/start" className="tp-primary tp-link-button">我也做一张</Link>
                  )}
                  {profile && url && <CopyButton value={url} label="复制链接" />}
                </>
              }
            />
            )}
            {page && (
              <div className="tp-actions">
                {profile?.is_owner ? <Link href="/me" className="tp-primary tp-link-button">编辑我的主页</Link> : <Link href="/start" className="tp-primary tp-link-button">我也做一张</Link>}
                {profile && url && <CopyButton value={url} label="复制链接" />}
              </div>
            )}
          </>
        ) : (
          <div className="tp-missing">
            <p>这个主页不存在，或者现在不对你开放。</p>
            <Link href="/start" className="tp-primary tp-link-button">做一张我的</Link>
          </div>
        )}
      </div>
    </main>
  );
}
