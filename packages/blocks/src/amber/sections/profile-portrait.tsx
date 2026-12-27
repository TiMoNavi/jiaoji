"use client";

import { useState } from "react";
import { DEFAULT_AVATAR_URLS, DefaultAvatar } from "../../avatar-art";
import type { AmberImage } from "../types";

export function ProfilePortrait({
  media,
  fallback,
  contact = false,
}: {
  media?: AmberImage | null;
  fallback?: string;
  contact?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const className = contact ? undefined : "portrait";
  if (!media?.src || media.src === failed)
    return (
      <DefaultAvatar
        shape={contact ? "square" : "rect"}
        className={className}
        src={fallback ?? (contact ? DEFAULT_AVATAR_URLS.contact : DEFAULT_AVATAR_URLS.rect)}
      />
    );
  return (
    <img
      key={media.src}
      className={className}
      src={media.src}
      alt={media.alt ?? ""}
      loading={contact ? "lazy" : "eager"}
      decoding="async"
      style={{ objectPosition: media.position, objectFit: media.fit }}
      onError={() => setFailed(media.src)}
    />
  );
}
