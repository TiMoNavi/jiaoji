import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import type { SlotUpdate } from "./types";
import type { MemberHome } from "@jiaoji/schema";
import { useEffect, useState, useCallback } from "react";
import { refreshDelay } from "./time";

type State = { home: MemberHome | null; error?: string; login?: boolean };

async function read(eventId: string, signal: AbortSignal) {
  const home = await api<MemberHome>(`/events/${eventId}/home`, "GET", undefined, signal);
  if (home?.event_id !== eventId || !home.phases || !home.main || !home.slots) {
    throw new Error("收到的活动信息不完整，请刷新重试。");
  }
  return home;
}

function subscribe(eventId: string, save: (state: State) => void) {
  let current: AbortController | undefined;
  let timer: number;
  function cancel() {
    current?.abort();
    window.clearTimeout(timer);
  }

  async function update() {
    cancel();
    if (document.hidden) return;
    const controller = (current = new AbortController());
    const limit = window.setTimeout(() => controller.abort("timeout"), 18_000);
    try {
      const home = await read(eventId, controller.signal);
      if (current !== controller || controller.signal.aborted) return;
      save({ home });
      if (home.status !== "cancelled") timer = window.setTimeout(update, refreshDelay(home));
    } catch (failure) {
      if (
        current !== controller ||
        (controller.signal.aborted && controller.signal.reason !== "timeout")
      )
        return;
      const login = failure instanceof ApiFailure && failure.code === "unauthorized";
      save({ home: null, error: errorText(failure), login });
    } finally {
      window.clearTimeout(limit);
    }
  }

  void update();
  document.addEventListener("visibilitychange", update);
  window.addEventListener("pageshow", update);
  return () => {
    cancel();
    document.removeEventListener("visibilitychange", update);
    window.removeEventListener("pageshow", update);
  };
}

export function useHome(eventId: string) {
  const [state, setState] = useState<State>({ home: null });
  const [version, bump] = useState(0);
  const refresh = useCallback(() => {
    setState((prev) => (prev.error ? { home: null } : prev));
    bump((value) => value + 1);
  }, []);
  useEffect(() => subscribe(eventId, setState), [eventId, version]);
  function reconcile(current: SlotUpdate) {
    if (current.event_id !== eventId) return;
    setState((prev) =>
      prev.home?.event_id === eventId && prev.home.status !== "cancelled"
        ? { ...prev, home: { ...prev.home, slots: current.slots } }
        : prev,
    );
    bump((value) => value + 1);
  }
  return { ...state, refresh, reconcile };
}
