"use client";

import type { ProfileData } from "./profile-data";

/** 圆头像。没有照片的人用名字的最后一个字。 */
export function Avatar({ data, size }: { data: ProfileData; size: number }) {
  return (
    <span
      className="tp-face"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {data.avatar ? (
        // åç imgï¼固定尺寸的演示头像
        <img src={data.avatar} alt="" width={size} height={size} />
      ) : (
        data.name.slice(-1)
      )}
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
 * “发布好了”页面和分享图用它。
 */
export function MatchCard({ data, headline, onClick, tabIndex }: Props) {
  const line = headline ?? data.offers?.[0] ?? data.opening ?? "刚到现场，还在认识大家";
  const keywords = [...new Set([data.role, ...data.tags])].filter(Boolean).slice(0, 3);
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
          <span className="tp-card-tags">
            {keywords.map((word) => (
              <i key={word}>{word}</i>
            ))}
          </span>
        </span>
      </span>
      <span className="tp-card-line">{line}</span>
    </Tag>
  );
}
