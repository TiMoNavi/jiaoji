import { useState, useRef, useCallback, useEffect, type ComponentType } from "react";
import type { ContactActions } from "@jiaoji/web-kit/contacts";
import { inViewport, reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { refresh, type Actions, type Decision, type Snapshot } from "./refresh";
import type { Introduction, ListScope, Tab } from "./route";
import { actionable, profileSource, resolveInbox, type Row } from "./rows";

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

function requestsVisible(list: HTMLElement | null) {
  if (!list) return false;
  return Array.from(list.querySelectorAll("[data-contact],[data-pending]")).some(inViewport);
}

// 在对方撤回、补充留言或调整授权后更新当前页面。收件箱整批读取，不逐条刷新。
function useVisibleRequests(
  actions: Actions,
  snapshot: Snapshot,
  setSnapshot: React.Dispatch<React.SetStateAction<Snapshot>>,
  busy: boolean,
) {
  const list = useRef<HTMLElement>(null);
  const { data } = snapshot;
  useEffect(() => {
    if (!data || busy) return;
    const apply = (fresh: Snapshot) =>
      setSnapshot((prior) => (prior.data === data ? fresh : prior));
    return reviewVisible({
      initialDelay: list.current?.querySelector("[data-pending]") ? 15_000 : 30_000,
      read: async (signal) => (requestsVisible(list.current) ? refresh(actions, signal) : null),
      accept(fresh) {
        if (!fresh) return true;
        apply(fresh);
        return false;
      },
      fail: () => apply({ error: "暂时无法确认请求状态，请刷新收件箱。" }),
      conceal: () => apply({}),
    });
  }, [data, actions, setSnapshot, busy]);
  return list;
}

function useLiveInbox(actions: Actions) {
  const current = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>({});
  const [busy, setBusy] = useState(true);
  const list = useVisibleRequests(actions, snapshot, setSnapshot, busy);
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
      if (change) setProfile(null);
      else hide();
      setBusy(true);
      try {
        const fresh = await refresh(actions, operation.signal, change);
        if (operation.signal.aborted) return;
        setSnapshot(fresh);
        return fresh;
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
  return { ...snapshot, list, load, update, busy, profile, setProfile };
}

export function useMailbox(actions: Features, scope: ListScope, onChange?: () => void) {
  const [choice, choose] = useState<Tab>();
  const state = useLiveInbox(actions);
  const { data } = state;
  const empty = { incoming: [], outgoing: [], contacts: [] };
  const view = resolveInbox(data ?? empty, scope, choice);
  const profile =
    view.rows.find(
      (row) =>
        row.id === state.profile?.id &&
        !!profileSource(row) &&
        JSON.stringify(profileSource(row)) === JSON.stringify(profileSource(state.profile)),
    ) ?? null;
  function decide(change: Decision) {
    if (state.busy || !view.rows.some((row) => actionable(row, change))) return;
    void state.update(change).then((fresh) => {
      if (!fresh?.data) return;
      if ("action" in change && change.action === "withdraw" && fresh.notice) choose("outgoing");
      onChange?.();
    });
  }
  return { ...state, ...view, profile, decide, choose, actions, scope };
}
export type Mailbox = ReturnType<typeof useMailbox>;
