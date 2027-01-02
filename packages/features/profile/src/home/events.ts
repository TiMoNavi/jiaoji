import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Uuid, type EventSummary, type MyEvents } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { sharingScope } from "../publication";
import type { Scope } from "../sharing-feedback";

function useEventSelection() {
  const requested = useSearchParams().getAll("event");
  const select = (id: string) => {
    const url = new URL(location.href);
    url.searchParams.set("event", id);
    history.replaceState(null, "", url);
  };
  return { requested, select };
}

export const chatLink = (scope: Scope, review = false) => {
  const query = new URLSearchParams();
  const selected = scope.event?.id ?? scope.requested;
  if (selected !== undefined) query.set("event", selected);
  if (review) query.set("step", "review");
  return query.size ? "/chat?" + query : "/chat";
};

export function useHomeEvents(userId?: string) {
  const [list, setList] = useState<{ userId: string; events?: EventSummary[] }>();
  const [attempt, setAttempt] = useState(0);
  const { requested, select } = useEventSelection();
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    void api<MyEvents>("/events", "GET", undefined, signal).then(
      (events) => {
        if (controller.signal.aborted) return;
        const all = [...events.organized, ...events.joined].filter(
          (item) => item.status === "published",
        );
        setList({ userId, events: all });
      },
      () => {
        if (!controller.signal.aborted) setList({ userId });
      },
    );
    return () => controller.abort();
  }, [userId, attempt]);
  const current = list?.userId === userId ? list : null;
  const scope: Scope = {
    ...sharingScope(current?.events ?? [], current?.events ? requested : []),
    // 编辑入口保留指定场次，由访谈页重新核对权限。不能让无权的场次跳回默认活动。
    requested: !requested.length
      ? undefined
      : requested.length === 1
        ? (Uuid.safeParse(requested[0]).data ?? "")
        : "",
    retry: current && !current.events ? retry : undefined,
    select,
  };
  return { eventCount: current?.events?.length ?? null, scope };
}
