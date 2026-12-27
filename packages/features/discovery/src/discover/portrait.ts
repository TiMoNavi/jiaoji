import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure } from "@jiaoji/api-client";
import type { DiscoveryPerson, PersonDetail } from "@jiaoji/schema";
import { inViewport, reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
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
    ["conflict", "forbidden", "not_found", "unauthorized", "gone"].includes(error.code)
  );
}

// 限制同屏多卡和快速滚动时的读取并发。只留下头像地址，点开仍须重新验权。
const lanes = [Promise.resolve(), Promise.resolve(), Promise.resolve()];
let next = 0;
function readPortrait(event: string, person: DiscoveryPerson, signal: AbortSignal) {
  const index = next++ % lanes.length;
  const request = lanes[index]!.then(() =>
    loadAuthorized(
      {
        eventId: event,
        person,
        load: () => detailFor(event, person, signal),
      },
      signal,
    ),
  );
  lanes[index] = request.then(
    () => undefined,
    () => undefined,
  );
  return request;
}

function observeCard(element: HTMLElement, visible: (value: boolean) => void) {
  if (typeof IntersectionObserver !== "undefined") {
    const observer = new IntersectionObserver((entries) =>
      visible(!!entries.at(-1)?.isIntersecting),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }
  const check = () => visible(inViewport(element));
  check();
  window.addEventListener("resize", check);
  document.addEventListener("scroll", check, true);
  return () => {
    window.removeEventListener("resize", check);
    document.removeEventListener("scroll", check, true);
  };
}

function whenVisible(element: HTMLElement, start: () => () => void, conceal: () => void) {
  let active = true;
  let stop: (() => void) | undefined;
  let expiry = window.setTimeout(conceal, 30_000);
  const disconnect = observeCard(element, (visible) => {
    if (!active) return;
    if (visible) {
      window.clearTimeout(expiry);
      stop ??= start();
    } else if (stop) {
      stop();
      stop = undefined;
      expiry = window.setTimeout(conceal, 30_000);
    }
  });
  return () => {
    active = false;
    window.clearTimeout(expiry);
    disconnect();
    stop?.();
  };
}

type Source = { event: string; person: DiscoveryPerson; returning?: boolean };
function usePortraitState(returning: boolean | undefined, expire: () => void) {
  const due = useRef(0);
  const [src, show] = useState(fallback);
  const [status, setStatus] = useState<"ready" | "checking" | "retry">(
    returning ? "checking" : "ready",
  );
  const [attempt, bump] = useState(0);
  const fail = useCallback(
    (error: unknown) => {
      if (revoked(error)) return expire();
      due.current = 0;
      setStatus("retry");
    },
    [expire],
  );
  const retry = () => {
    setStatus("checking");
    bump((n) => n + 1);
  };
  return { due, src, show, status, setStatus, attempt, fail, retry };
}

export function usePortrait(source: Source, expire: () => void, paused: boolean) {
  const { event, person, returning } = source;
  const card = useRef<HTMLElement>(null);
  const [data, setData] = useState(person.card);
  const { due, src, show, status, setStatus, attempt, fail, retry } = usePortraitState(
    returning,
    expire,
  );
  useEffect(() => {
    if (!card.current || paused) return;
    const conceal = () => setStatus("checking");
    return whenVisible(
      card.current,
      () =>
        reviewVisible({
          initialDelay: Math.max(100, due.current - Date.now()),
          read: (signal) => readPortrait(event, person, signal),
          accept(detail) {
            due.current = Date.now() + 30_000;
            setStatus("ready");
            setData(detail.card);
            const photo = portraitOf(event, detail);
            show(!detail.card || detail.card.avatar?.src === photo ? photo : fallback);
            return true;
          },
          conceal,
          fail,
        }),
      conceal,
    );
  }, [event, person, paused, fail, attempt, due, setStatus, show]);
  return { card, data, src, status, retry, fail, reset: () => show(fallback) };
}
