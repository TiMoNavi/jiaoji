import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { Uuid } from "@jiaoji/schema";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";

export type InboxProps = { eventId: string; tab: "incoming" | "outgoing"; onChange: () => void };
export type InboxSlot = { renderInbox?: (props: InboxProps) => ReactNode };
export type Summary = {
  incoming: Map<string, string>;
  outgoing: Map<string, string>;
  connected: Set<string>;
};
type Load = { items?: Summary; error?: string };
type Row = {
  id: string;
  requesterId?: string;
  targetId?: string;
  event_id: string;
  status: string;
};
type Requests = { incoming: Row[]; outgoing: Row[]; connected?: string[] };

export function scopedRequests(data: Requests, event: string): Summary {
  const invalid = () => new Error("暂时无法核对本场请求，请重新读取。");
  const ids = new Set<string>();
  const peers = new Set<string>();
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
        peers.has(peer)
      )
        throw invalid();
      ids.add(id);
      peers.add(peer);
      result.set(peer, id);
    }
    return result;
  }
  const incoming = pick(data?.incoming, "requesterId");
  const outgoing = pick(data?.outgoing, "targetId");
  const connected = new Set<string>();
  if (!Array.isArray(data.connected)) throw invalid();
  for (const id of data.connected) {
    if (!Uuid.safeParse(id).success || peers.has(id) || connected.has(id)) throw invalid();
    connected.add(id);
  }
  return { incoming, outgoing, connected };
}

// 刷卡列表只批量读取本场申请和好友的编号，详情经独立授权后再读取。
export async function readRequests(event: string, signal: AbortSignal) {
  const path = "/contacts/requests?event_id=" + encodeURIComponent(event) + "&include_friends=1";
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
