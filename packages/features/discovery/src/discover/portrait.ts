import { useEffect, useRef, useState } from "react";
import { ApiFailure } from "@jiaoji/api-client";
import type { DiscoveryPerson, PersonDetail } from "@jiaoji/schema";
import { loadAuthorized } from "../person-access";
import { detailFor } from "./requests";

export const fallback = "/avatars/default-circle.png";
export function portraitOf(event: string, detail: PersonDetail) {
  if (!detail.page?.meta?.publishedNo || detail.page.meta.view !== "event") return fallback;
  const owner = detail.page.owner;
  const { handle, avatar } = owner ?? {};
  if (!handle || !avatar) return fallback;
  const legacy = "/api/avatars/" + encodeURIComponent(handle);
  if (avatar.src === legacy) return legacy;
  if (!avatar.mediaId) return fallback;
  const path =
    "/api/profiles/" +
    encodeURIComponent(handle) +
    "/media/" +
    avatar.mediaId +
    "?event_id=" +
    event;
  return avatar.src === path ? path : fallback;
}
export function revoked(error: unknown) {
  return (
    error instanceof ApiFailure &&
    ["conflict", "forbidden", "not_found", "unauthorized"].includes(error.code)
  );
}

// 发现接口只给姓名和理由。头像进入视口才取本场获准版本，整份主页不留作点击时的缓存。
export function usePortrait(event: string, person: DiscoveryPerson, expire: () => void) {
  const image = useRef<HTMLImageElement>(null);
  const [src, show] = useState(fallback);
  useEffect(() => {
    if (!image.current || typeof IntersectionObserver === "undefined") return;
    const request = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((item) => item.isIntersecting)) return;
      observer.disconnect();
      void loadAuthorized({
        eventId: event,
        person,
        load: () => detailFor(event, person, request.signal),
      }).then(
        (detail) => {
          if (!request.signal.aborted) show(portraitOf(event, detail));
        },
        (error) => {
          if (!request.signal.aborted && revoked(error)) expire();
        },
      );
    });
    observer.observe(image.current);
    return () => {
      observer.disconnect();
      request.abort();
    };
  }, [event, person, expire]);
  return { image, src, reset: () => show(fallback) };
}
