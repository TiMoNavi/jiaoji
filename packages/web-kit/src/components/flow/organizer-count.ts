"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useState } from "react";
import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { eventPhase, matchesPageAccount } from "../../lib/session";

type Timing = Pick<EventSummary, "status" | "starts_at" | "ends_at" | "time_pending" | "untimed">;
type Details = Pick<EventSummary, "id" | "status"> & { info: Omit<Timing, "status"> };
type Report = (eventId: string, memberCount: number, timing?: Timing) => void;
export const OrganizerCountContext = createContext<Report | null>(null);

export function useOrganizerMemberCount(
  eventId: string,
  memberCount: number,
  event?: Details,
  clockStage?: string,
) {
  const report = useContext(OrganizerCountContext);
  const { id, status } = event ?? {};
  const { starts_at, ends_at, untimed, time_pending } = event?.info ?? {};
  // 详情可能先于侧栏会话返回。会话就绪时只补交列表有权展示的字段。
  useLayoutEffect(() => {
    if (id === undefined) return report?.(eventId, memberCount);
    if (id !== eventId || !status || starts_at === undefined || ends_at === undefined) return;
    report?.(eventId, memberCount, { status, starts_at, ends_at, untimed, time_pending });
  }, [
    report,
    eventId,
    memberCount,
    id,
    status,
    starts_at,
    ends_at,
    untimed,
    time_pending,
    clockStage,
  ]);
}

function sameTiming(item: EventSummary, timing: Timing) {
  return (
    item.status === timing.status &&
    item.starts_at === timing.starts_at &&
    item.ends_at === timing.ends_at &&
    !!item.untimed === !!timing.untimed &&
    !!item.time_pending === !!timing.time_pending
  );
}

function updateEvent(
  events: MyEvents,
  checkedAt: number,
  eventId: string,
  memberCount: number,
  timing?: Timing,
) {
  const item = events.organized.find((event) => event.id === eventId);
  if (item?.role !== "organizer") return;
  // 复用管理页跨过起止时间时的更新。即使时间字段没改，侧栏也要重新选出当前场次。
  const changedTiming =
    !!timing && (!sameTiming(item, timing) || eventPhase(item, checkedAt) !== eventPhase(item));
  if (!changedTiming && item.member_count === memberCount) return;
  const updated = { ...item, ...timing, member_count: memberCount };
  const organized = events.organized.map((event) => (event === item ? updated : event));
  return { events: { ...events, organized }, changedTiming };
}

export function useSidebarEvents(source: MyEvents | null, scope: string | null) {
  // 只在浏览器读到活动列表后才需要比较起止时间，静态预渲染不读时钟。
  const checkedAt = source && typeof window !== "undefined" ? Date.now() : 0;
  const fresh = { source, scope, events: source, changedTiming: false, checkedAt };
  const [snapshot, setSnapshot] = useState(fresh);
  // 切场保留本次会话已读到的人数和时间，重新加载列表或换账号则整份替换。
  const changed = snapshot.source !== source || snapshot.scope !== scope;
  if (changed) setSnapshot(fresh);
  const report = useCallback<Report>(
    (eventId, memberCount, timing) => {
      if (!scope || !matchesPageAccount(scope)) return;
      const path = window.location.pathname.toLowerCase().replace(/\/$/, "");
      if (path !== "/organizer/" + eventId.toLowerCase()) return;
      setSnapshot((current) => {
        if (!current.events || current.source !== source || current.scope !== scope) return current;
        const update = updateEvent(current.events, current.checkedAt, eventId, memberCount, timing);
        if (!update) return current;
        return {
          ...current,
          events: update.events,
          checkedAt: Date.now(),
          changedTiming: current.changedTiming || update.changedTiming,
        };
      });
    },
    [scope, source],
  );
  const { events, changedTiming } = changed ? fresh : snapshot;
  return { events, changedTiming, report };
}
