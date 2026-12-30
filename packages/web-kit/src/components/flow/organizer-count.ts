"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useState } from "react";
import type { MyEvents } from "@jiaoji/schema";
import { matchesPageAccount } from "../../lib/session";

type Report = (eventId: string, memberCount: number) => void;
export const OrganizerCountContext = createContext<Report | null>(null);

export function useOrganizerMemberCount(eventId: string, memberCount: number) {
  const report = useContext(OrganizerCountContext);
  // 详情可能先于侧栏会话返回。会话就绪时补交当前值。
  useLayoutEffect(() => report?.(eventId, memberCount), [report, eventId, memberCount]);
}

function updateCount(events: MyEvents, eventId: string, memberCount: number) {
  const item = events.organized.find((event) => event.id === eventId);
  if (item?.role !== "organizer" || item.member_count === memberCount) return events;
  const organized = events.organized.map((event) =>
    event === item ? { ...event, member_count: memberCount } : event,
  );
  return { ...events, organized };
}

export function useSidebarEvents(source: MyEvents | null, scope: string | null) {
  const [snapshot, setSnapshot] = useState({ source, scope, events: source });
  // 切场保留本次会话已读到的人数，重新加载列表或换账号则整份替换。
  const changed = snapshot.source !== source || snapshot.scope !== scope;
  if (changed) setSnapshot({ source, scope, events: source });
  const report = useCallback<Report>(
    (eventId, memberCount) => {
      if (!scope || !matchesPageAccount(scope)) return;
      const path = window.location.pathname.toLowerCase().replace(/\/$/, "");
      if (path !== "/organizer/" + eventId.toLowerCase()) return;
      setSnapshot((current) => {
        if (!current.events || current.source !== source || current.scope !== scope) return current;
        const events = updateCount(current.events, eventId, memberCount);
        return events === current.events ? current : { ...current, events };
      });
    },
    [scope, source],
  );
  return { events: changed ? source : snapshot.events, report };
}
