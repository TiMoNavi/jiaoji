import { useState, useRef, useCallback, useEffect, type ComponentType } from "react";
import type { ContactActions } from "@jiaoji/web-kit/contacts";
import { refresh, type Actions, type Decision, type Snapshot } from "./refresh";
import type { Introduction, ListScope, Tab } from "./route";
import { resolveInbox, type Row } from "./rows";

export type Features = Actions &
  Pick<ContactActions, "Channels"> & {
    Introduction: ComponentType<Introduction>;
    MeetingFeedback: ComponentType<{ eventId: string; grantId: string }>;
  };

function useReload(
  load: () => void,
  current: { current: AbortController | null },
  hide: () => void,
) {
  useEffect(() => {
    function clear() {
      current.current?.abort();
      current.current = null;
    }
    function lock() {
      clear();
      hide();
    }
    function change() {
      if (document.hidden) lock();
      else load();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) load();
    }
    function accountChanged() {
      clear();
      change();
    }
    load();
    window.addEventListener("jiaoji-account", accountChanged);
    document.addEventListener("visibilitychange", change);
    window.addEventListener("pageshow", restore);
    window.addEventListener("pagehide", lock);
    return () => {
      clear();
      window.removeEventListener("jiaoji-account", accountChanged);
      document.removeEventListener("visibilitychange", change);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("pagehide", lock);
    };
  }, [load, current, hide]);
}

function useLiveInbox(actions: Actions) {
  const current = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>({});
  const [busy, setBusy] = useState(true);
  const [profile, setProfile] = useState<Row | null>(null);
  const hide = useCallback(() => {
    setSnapshot({});
    setProfile(null);
  }, []);
  const update = useCallback(
    async (change?: Decision) => {
      if (current.current) return;
      const operation = new AbortController();
      current.current = operation;
      hide();
      setBusy(true);
      try {
        const fresh = await refresh(actions, operation.signal, change);
        if (!operation.signal.aborted) setSnapshot(fresh);
      } catch {
        if (!operation.signal.aborted) setSnapshot({ error: "收件箱暂不可用，请刷新后重试" });
      } finally {
        if (current.current === operation) {
          current.current = null;
          setBusy(false);
        }
      }
    },
    [actions, hide],
  );
  const load = useCallback(() => void update(), [update]);
  useReload(load, current, hide);
  return { ...snapshot, load, update, busy, profile, setProfile };
}

export function useMailbox(actions: Features, scope: ListScope) {
  const [choice, choose] = useState<Tab>();
  const state = useLiveInbox(actions);
  const { data } = state;
  const empty = { incoming: [], outgoing: [], contacts: [] };
  const view = resolveInbox(data ?? empty, scope, choice);
  function decide(change: Decision) {
    if (data?.incoming.some((item) => item.id === change.id && item.status === "pending"))
      void state.update(change);
  }
  return { ...state, ...view, decide, choose, actions, scope };
}
export type Mailbox = ReturnType<typeof useMailbox>;
