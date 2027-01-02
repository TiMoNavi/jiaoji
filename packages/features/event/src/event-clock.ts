import type { OwnedEvent } from "@jiaoji/schema";
import { useEffect, useState } from "react";

export function nextEventBoundary(event: OwnedEvent, now: number) {
  if (event.status !== "published") return;
  return [event.info.starts_at, event.info.ends_at, event.join_deadline]
    .map((value) => Date.parse(value ?? ""))
    .filter((ms) => ms > now)
    .sort((left, right) => left - right)[0];
}

// 发布完成页可能一直开着。它和后台只在下一个开场、截止或结束时刻重新计算，不轮询。
export function useEventTime(event: OwnedEvent) {
  const [now, change] = useState(Date.now);
  const boundary = nextEventBoundary(event, now);
  useEffect(() => {
    if (boundary === undefined) return;
    const wait = Math.max(0, Math.min(boundary - Date.now(), 2_147_000_000));
    const handle = window.setTimeout(() => change(Date.now()), wait);
    return () => clearTimeout(handle);
  }, [boundary, now]);
  return Math.max(now, Date.now());
}
