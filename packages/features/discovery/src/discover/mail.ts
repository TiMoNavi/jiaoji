import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { Uuid } from "@jiaoji/schema";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";

export type InboxProps = { eventId: string; tab: "incoming" | "outgoing"; onChange: () => void };
export type InboxSlot = { renderInbox?: (props: InboxProps) => ReactNode };
type Summary = { incoming: Map<string, string>; outgoing: Map<string, string> };
type Load = { items?: Summary; error?: string };
type Row = {
  id: string;
  requesterId?: string;
  targetId?: string;
  event_id: string;
  status: string;
};
type Requests = { incoming: Row[]; outgoing: Row[] };

export function scopedRequests(data: Requests, event: string): Summary {
  const invalid = () => new Error("暂时无法核对本场请求，请重新读取。");
  const ids = new Set<string>();
  function pick(rows: Row[], key: "requesterId" | "targetId") {
    const result = new Map<string, string>();
    if (!Array.isArray(rows)) throw invalid();
    for (const row of rows) {
      const id = Uuid.safeParse(row?.id).data,
        peer = Uuid.safeParse(row?.[key]).data;
      if (
        !id ||
        !peer ||
        row.event_id !== event ||
        row.status !== "pending" ||
        ids.has(id) ||
        result.has(peer)
      )
        throw invalid();
      ids.add(id);
      result.set(peer, id);
    }
    return result;
  }
  return {
    incoming: pick(data?.incoming, "requesterId"),
    outgoing: pick(data?.outgoing, "targetId"),
  };
}

// 推荐只读取本场待处理的请求号和关联人的编号。联系渠道留在收件箱。
export async function readRequests(event: string, signal: AbortSignal) {
  const path = "/contacts/requests?event_id=" + encodeURIComponent(event);
  const timed = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  return scopedRequests(await api<Requests>(path, "GET", undefined, timed), event);
}

export function useMail(event: string, enabled: boolean) {
  const [mail, set] = useState<Load>({});
  const [version, bump] = useState(0);
  const refresh = useCallback(() => bump((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
    return reviewVisible({
      read: (signal) => readRequests(event, signal),
      accept(items) {
        set({ items });
        return true;
      },
      conceal: () => set({}),
      fail: (error) => set({ error: errorText(error) }),
    });
  }, [event, enabled, version]);
  return { ...mail, refresh };
}
