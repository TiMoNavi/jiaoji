/** 现场板块（日程、签到）的浏览器接口。 */
import type { ActivityList, ActivityView } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";

/** 请求号：局域网用 http 打开时没有 crypto.randomUUID，自己拼一个 */
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const activityAction = (
  eventId: string,
  activityId: string,
  action: string,
  input: unknown,
) =>
  api<ActivityView>(`/events/${eventId}/activities/${activityId}/actions`, "POST", {
    action,
    input,
    request_id: newId(),
  });

/** 读板块列表；传 refreshMs 就定时刷新 */
export function useActivities(eventId: string, refreshMs?: number) {
  const [items, setItems] = useState<ActivityView[] | null>(null);
  const [error, setError] = useState("");
  const [me, setMe] = useState<Omit<ActivityList, "items">>({
    role: "member",
    participant: true,
    onsite: false,
  });
  const load = useCallback(
    () =>
      api<ActivityList>(`/events/${eventId}/activities`).then(
        ({ items: next, ...who }) => {
          setItems(next);
          setMe(who);
          setError("");
        },
        (failure) => setError(errorText(failure)),
      ),
    [eventId],
  );
  useEffect(() => {
    void load();
    if (!refreshMs) return;
    const timer = setInterval(() => void load(), refreshMs);
    return () => clearInterval(timer);
  }, [load, refreshMs]);
  return { items, ...me, error, load };
}

export const clockText = (iso: string) =>
  new Date(iso).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });

export const dayText = (iso: string) =>
  new Date(iso).toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" });
