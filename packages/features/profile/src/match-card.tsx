"use client";

import { useEffect, useState } from "react";
import { fetchVisitorImage, visitorFallback, visitorPhoto } from "@jiaoji/api-client";
import type { ProfileData } from "./profile-data";

function usePublicAvatar(path?: string) {
  const [loaded, setLoaded] = useState<{ path: string; url: string }>();
  useEffect(() => {
    if (!path || !visitorPhoto(path)) return;
    let alive = true;
    let url: string | undefined;
    void fetchVisitorImage(path).then((bytes) => {
      if (!alive || !bytes) return;
      url = URL.createObjectURL(bytes);
      setLoaded({ path, url });
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return loaded && loaded.path === path ? loaded.url : visitorFallback;
}

/** 公开头像不可读时使用已有的默认图，不能尝试本人访问的图片地址。 */
export function Avatar({ data, size }: { data: ProfileData; size: number }) {
  const src = usePublicAvatar(data.avatar);
  return (
    <span className="tp-face" style={{ width: size, height: size }} aria-hidden>
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        onError={({ currentTarget }) => {
          if (currentTarget.getAttribute("src") !== visitorFallback)
            currentTarget.src = visitorFallback;
        }}
      />
    </span>
  );
}

type Props = {
  data: ProfileData;
  /** 那一句话；不传就用 TA 能提供的第一条 */
  headline?: string;
  onClick?: () => void;
  tabIndex?: number;
};

/**
 * 画像简卡：头像、名字、关键词、一句话。没有边框，靠细线隔开。
 * 仅在“发布好了”页面展示。下载图片使用完整的个人说明书。
 */
export function MatchCard({ data, headline, onClick, tabIndex }: Props) {
  const line = headline ?? data.offers?.[0] ?? data.opening ?? "个人说明书";
  const keywords = [...new Set([data.role, ...data.tags])]
    .filter((word) => word && word !== line)
    .slice(0, 3);
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      className="tp-card"
      {...(onClick
        ? {
            type: "button" as const,
            onClick,
            tabIndex,
            "aria-label": `${data.name}：${line}，看 TA 的画像`,
          }
        : {})}
    >
      <span className="tp-card-head">
        <Avatar data={data} size={44} />
        <span className="tp-card-who">
          <b>{data.name}</b>
          {keywords.length > 0 && (
            <span className="tp-card-tags">
              {keywords.map((word) => (
                <i key={word}>{word}</i>
              ))}
            </span>
          )}
        </span>
      </span>
      <span className="tp-card-line">{line}</span>
    </Tag>
  );
}
