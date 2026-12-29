import { useState, useMemo, useRef, useCallback, useEffect, type ComponentType } from "react";
import { mailboxLoader } from "./loader";
import { LOGOUT_SIGNAL } from "@jiaoji/web-kit/lib/session";
import { mailboxAccount, watchMailboxFocus } from "./account";
import { contactChangeSignal, type ContactActions } from "@jiaoji/web-kit/contacts";
import { inViewport, reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { refresh, type Actions, type Decision, type Snapshot } from "./refresh";
import type { Introduction, ListScope, Tab } from "./route";
import { actionable, profileSource, resolveInbox, type Row } from "./rows";

export type Features = Actions &
  Pick<ContactActions, "Channels"> & {
    Introduction: ComponentType<Introduction>;
    MeetingFeedback: ComponentType<{ eventId: string; grantId: string }>;
  };

function useReload(load: () => void, clear: () => void, hide: () => void) {
  useEffect(() => {
    function lock() {
      clear();
      hide();
    }
    function change() {
      if (document.hidden) lock();
      else load();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) change();
    }
    function accountChanged() {
      lock();
      if (!document.hidden) load();
    }
    function storage(event: StorageEvent) {
      if (event.key === LOGOUT_SIGNAL && event.newValue) {
        lock();
        return window.location.reload();
      }
      if (!event.key || event.key === contactChangeSignal || event.key.startsWith("jiaoji-account"))
        accountChanged();
    }
    change();
    const events = new AbortController();
    const options = { signal: events.signal };
    window.addEventListener("storage", storage, options);
    window.addEventListener("jiaoji-account", accountChanged, options);
    document.addEventListener("visibilitychange", change, options);
    window.addEventListener("pageshow", restore, options);
    window.addEventListener("pagehide", lock, options);
    return () => {
      events.abort();
      clear();
    };
  }, [load, clear, hide]);
}

function requestsVisible(list: HTMLElement | null) {
  if (!list) return false;
  return Array.from(list.querySelectorAll("[data-contact],[data-pending],[data-message]")).some(
    inViewport,
  );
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
      initialDelay: list.current?.querySelector("[data-contact]") ? 2_500 : 15_000,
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

function useAccountFocus(
  verify: (signal: AbortSignal) => Promise<void>,
  cancel: () => void,
  commit: (snapshot: Snapshot) => void,
  active: boolean,
) {
  const [checking, set] = useState(false);
  useEffect(() => {
    if (!active) return;
    const stop = watchMailboxFocus({
      verify,
      checking: set,
      fail() {
        cancel();
        commit({ error: "暂时无法确认当前账号，请刷新收件箱。" });
      },
    });
    return () => {
      stop();
      set(false);
    };
  }, [active, verify, cancel, commit]);
  return checking;
}

function useLiveInbox(features: Actions) {
  const [snapshot, setSnapshot] = useState<Snapshot>({});
  const [busy, setBusy] = useState(true);
  const [profile, setProfile] = useState<Row | null>(null);
  const hide = useCallback(() => {
    setSnapshot({});
    setProfile(null);
  }, []);
  const commit = useCallback((fresh: Snapshot) => {
    setSnapshot(fresh);
    setBusy(false);
  }, []);
  const { actions, verify } = useMemo(
    () =>
      mailboxAccount(features, () => {
        hide();
        window.location.reload();
      }),
    [features, hide],
  );
  const list = useVisibleRequests(actions, snapshot, setSnapshot, busy);
  const loader = useMemo(
    () =>
      mailboxLoader(actions, {
        hide,
        start() {
          setProfile(null);
          setBusy(true);
        },
        commit,
      }),
    [actions, hide, commit],
  );
  useReload(loader.load, loader.cancel, hide);
  const checking = useAccountFocus(verify, loader.cancel, commit, !!snapshot.data);
  return { ...snapshot, list, ...loader, checking, busy, profile, setProfile };
}

export function useMailbox(actions: Features, scope: ListScope, onChange?: () => void) {
  const [choice, setChoice] = useState<Tab>();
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
  function choose(tab: Tab) {
    if (state.switchTab(tab, view)) setChoice(tab);
  }
  function decide(change: Decision) {
    const source = view.rows.find((row) => actionable(row, change));
    if (state.busy || !source) return;
    void state.update(change, source).then((fresh) => {
      if (!fresh?.data) return;
      if ("action" in change && change.action === "withdraw" && fresh.notice) setChoice("outgoing");
      if ("action" in change && change.action === "disconnect" && fresh.notice) setChoice(view.tab);
      onChange?.();
    });
  }
  return { ...state, ...view, profile, decide, choose, actions, scope };
}
export type Mailbox = ReturnType<typeof useMailbox>;
