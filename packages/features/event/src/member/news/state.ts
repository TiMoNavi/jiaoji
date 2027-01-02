import type { MemberHome, NotificationPage } from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HomeActions } from "../types";
import {
  actOnNotification,
  loadNotifications,
  newsError,
  participationNotice,
  type NewsAction,
} from "./requests";

export type NewsProps = HomeActions;

type Operation = (signal: AbortSignal) => Promise<void>;

export function useRequest(snapshot?: MemberHome["notifications"]) {
  const current = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setError(""), [snapshot]);
  useEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [],
  );
  const run = useCallback(async (operation: Operation) => {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError("");
    try {
      await operation(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
    } catch (failure) {
      if (!controller.signal.aborted) setError(newsError(failure));
    } finally {
      if (current.current === controller) {
        setBusy(false);
        current.current = null;
      }
    }
  }, []);
  return { busy, error, run };
}

function usePage(home: MemberHome, expanded: boolean) {
  const eventId = home.event_id;
  const [page, setPage] = useState<NotificationPage>();
  const [cursors, setCursors] = useState<string[]>([]);
  const request = useRequest(expanded ? undefined : home.notifications);
  const load = useCallback(
    async (signal: AbortSignal, next: string[]) => {
      const result = await loadNotifications(eventId, signal, next.at(-1));
      signal.throwIfAborted();
      setPage(result);
      setCursors(next);
    },
    [eventId],
  );
  const turn = useCallback(
    (next: string[]) => {
      setPage(undefined);
      void request.run((signal) => load(signal, next));
    },
    [request.run, load],
  );
  useEffect(() => {
    if (expanded) turn([]);
  }, [expanded, turn]);
  return { page, load, turn, cursors, ...request };
}

export function useNews({ home, open, refresh, reconcile }: NewsProps, expanded: boolean) {
  const { page, load, turn, cursors, busy, error, run } = usePage(home, expanded);
  const [notice, setNotice] = useState<{ id: string; message: string }>();
  function act(action: NewsAction) {
    setNotice(undefined);
    void run(async (signal) => {
      const result = await actOnNotification(home.event_id, action, signal);
      signal.throwIfAborted();
      if (result.href) return window.location.assign(result.href);
      if (result.confirmed && reconcile) reconcile(result.confirmed);
      else if (result.mark || (action !== "all" && participationNotice(action.item))) refresh();
      if (result.destination) return open(result.destination, result.grantId, result.notice);
      if (result.message && action !== "all")
        setNotice({ id: action.item.id, message: result.message });
      if (result.mark && expanded) await load(signal, cursors);
    });
  }
  function changePage(next: string[]) {
    setNotice(undefined);
    turn(next);
  }
  return {
    busy,
    error,
    notice,
    act,
    summary: expanded ? page : home.notifications,
    pageNumber: cursors.length + 1,
    retry() {
      if (expanded) changePage([]);
      refresh();
    },
    previous: cursors.length ? () => changePage(cursors.slice(0, -1)) : undefined,
    next: page?.next_cursor ? () => changePage([...cursors, page.next_cursor!]) : undefined,
  };
}

export type NewsState = ReturnType<typeof useNews>;
