"use client";

import { useState } from "react";
import { DEFAULT_AVATAR_URLS, DefaultAvatar } from "../../avatar-art";
import type { AmberImage } from "../types";

type PhotoProps = {
  media?: AmberImage | null;
  className?: string;
  linked?: boolean;
  portrait?: "contact" | "rect";
  fallback?: string;
};

function UnavailablePhoto({
  portrait,
  fallback,
  className,
  linked,
  retry,
}: PhotoProps & { retry: () => void }) {
  if (portrait)
    return (
      <DefaultAvatar
        shape={portrait === "contact" ? "square" : "rect"}
        className={className}
        src={fallback ?? DEFAULT_AVATAR_URLS[portrait]}
      />
    );
  const style = `paper-photo-error ${className ?? ""}`;
  return linked ? (
    <span className={style}>预览图未加载，可打开链接查看</span>
  ) : (
    <button className={style} type="button" onClick={retry}>
      图片未加载，点击重试
    </button>
  );
}

export function Photo(props: PhotoProps) {
  const { media, portrait, className } = props;
  const [failed, setFailed] = useState<string>();
  if (!portrait && !media?.src) return null;
  if (!media?.src || media.src === failed)
    return <UnavailablePhoto {...props} retry={() => setFailed(undefined)} />;
  return (
    <img
      key={media.src}
      className={className}
      src={media.src}
      alt={media.alt ?? ""}
      loading={portrait === "rect" ? "eager" : "lazy"}
      decoding="async"
      style={{ objectPosition: media.position, objectFit: media.fit }}
      onError={() => setFailed(media.src)}
    />
  );
}

export function ProfilePortrait({ media, fallback }: Pick<PhotoProps, "media" | "fallback">) {
  return <Photo media={media} portrait="rect" fallback={fallback} className="portrait" />;
}
