/** 现场板块的浏览器接口。 */
import type { ActivityList, ActivityView } from "@jiaoji/schema";
import { useCallback, useEffect, useState, useRef } from "react";
import { api, errorText, ApiFailure } from "@jiaoji/api-client";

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
  api<ActivityView>(
    `/events/${eventId}/activities/${activityId}/actions`,
    "POST",
    {
      action,
      input,
      request_id: newId(),
    },
    AbortSignal.timeout(20_000),
  );

type Snapshot = { eventId: string; result: ActivityList | null; error: string; login?: boolean };
function readFailure(eventId: string, old: Snapshot | null, failure: unknown): Snapshot {
  const reason = failure instanceof ApiFailure ? failure.code : "";
  const reset =
    old?.eventId !== eventId || ["unauthorized", "forbidden", "not_found"].includes(reason);
  return {
    eventId,
    result: reset ? null : (old?.result ?? null),
    error: errorText(failure),
    login: reason === "unauthorized",
  };
}

/** 只允许当前场次的最后一次读取落屏。撤权后清掉旧名单和申请，网络抖动保留输入。 */
export function useActivities(eventId: string, refreshMs?: number) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      const result = await api<ActivityList>(
        `/events/${eventId}/activities`,
        "GET",
        undefined,
        signal,
      );
      if (!controller.signal.aborted) setSnapshot({ eventId, result, error: "" });
    } catch (failure) {
      if (!controller.signal.aborted) setSnapshot((old) => readFailure(eventId, old, failure));
    }
  }, [eventId]);
  useRefresh(load, pending, refreshMs);
  const current = snapshot?.eventId === eventId ? snapshot : null;
  const result = current?.result;
  return {
    items: result?.items ?? null,
    role: result?.role ?? "member",
    participant: result?.participant ?? false,
    onsite: result?.onsite ?? false,
    login: current?.login,
    error: current?.error ?? "",
    load,
  };
}

export const clockText = (iso: string) =>
  new Date(iso).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });

export const dayText = (iso: string) =>
  new Date(iso).toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" });

function useRefresh(
  load: () => Promise<void>,
  pending: { current: AbortController | null },
  refreshMs?: number,
) {
  useEffect(() => {
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = refreshMs ? setInterval(refresh, refreshMs) : undefined;
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pending.current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, refreshMs, pending]);
}
