import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@jiaoji/api-client";
import { currentHome, failure, loadPage, type Page, type Ready } from "./load";
import { recruitmentVia, recruitingRoute, sourceId, canTalk, type Home } from "./choices";
import { discoverLink, parseRoute, searchPath, type Route } from "./route";
import { changed } from "./requests";

export function nextCheck(page: Ready) {
  const { home, needs } = page;
  const times: Array<string | null | undefined> = [
    home.next_phase_at,
    home.poster.starts_at,
    home.poster.ends_at,
  ];
  for (const item of needs?.items ?? []) if (item.status === "active") times.push(item.expires_at);
  for (const slot of home.slots) times.push(slot.activity?.closes_at);
  const now = Date.parse(home.as_of);
  const delays = times
    .flatMap((stamp) => (stamp ? [Date.parse(stamp) - now] : []))
    .filter((ms) => ms > 0);
  const due = Math.min(...delays);
  return { delay: Math.min(due, 45_000) + 250, reload: due <= 45_000 };
}

function sameSources(before: Home, after: Home) {
  if (before.slots.length !== after.slots.length) return false;
  const latest = new Map(after.slots.map((slot) => [sourceId(slot) ?? slot.kind, slot]));
  return before.slots.every((slot) => {
    const next = latest.get(sourceId(slot) ?? slot.kind);
    if (next?.kind !== slot.kind || next.status !== slot.status) return false;
    const prior = slot.activity,
      current = next.activity;
    if (prior && "can_find_teammates" in prior) {
      return (
        !!current &&
        "can_find_teammates" in current &&
        current.can_find_teammates === prior.can_find_teammates &&
        current.joined === prior.joined
      );
    }
    return true;
  });
}

function sameAccess(before: Home, after: Home) {
  return (
    before.phase_version === after.phase_version &&
    before.current_phase === after.current_phase &&
    before.ended === after.ended &&
    before.profile.state === after.profile.state &&
    before.recommend.state === after.recommend.state &&
    canTalk(before) === canTalk(after) &&
    recruitmentVia(before) === recruitmentVia(after) &&
    sameSources(before, after)
  );
}

// 只轮询活动状态，不自动消耗发现或队内找人的新一批曝光。
function observe(page: Ready, fail: (error: unknown) => void) {
  const controller = new AbortController();
  let timer: number;
  function schedule(home: Home) {
    const { delay, reload } = nextCheck({ ...page, home });
    timer = window.setTimeout(() => {
      if (reload) fail(changed());
      else void check();
    }, delay);
  }
  async function check() {
    const { signal } = controller;
    try {
      const latest = await currentHome(
        page.route.event,
        AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      );
      if (signal.aborted) return;
      if (!sameAccess(page.home, latest)) fail(changed());
      else schedule(latest);
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }
  schedule(page.home);
  return () => {
    controller.abort();
    window.clearTimeout(timer);
  };
}

function subscribe(load: () => void, hide: () => void) {
  const visibility = () => (document.hidden ? hide() : load());
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) visibility();
  };
  const storage = (event: StorageEvent) => {
    if (!event.key || /^jiaoji-(account|profile-done)/.test(event.key)) visibility();
  };
  window.addEventListener("jiaoji-account", visibility);
  window.addEventListener("storage", storage);
  window.addEventListener("pageshow", back);
  window.addEventListener("pagehide", hide);
  window.addEventListener("popstate", visibility);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    window.removeEventListener("jiaoji-account", visibility);
    window.removeEventListener("storage", storage);
    window.removeEventListener("pageshow", back);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("popstate", visibility);
    document.removeEventListener("visibilitychange", visibility);
  };
}
function replace(route: Route) {
  history.replaceState(history.state, "", discoverLink(route));
}

type Batch = { reader: string; page: Ready };
// undefined 表示主动打开或刷新。后台返回只能复用当前账号的原场、原方向和原批次。
export async function readBatch(target: Route, signal: AbortSignal, prior?: Batch | null) {
  try {
    if (prior === null) throw changed();
    const { id } = await api<{ id: string }>("/account/me", "GET", undefined, signal);
    signal.throwIfAborted();
    const saved = prior?.page;
    if (
      !id ||
      (prior &&
        (id !== prior.reader ||
          target.via !== prior.page.route.via ||
          searchPath(target) !== searchPath(prior.page.route)))
    )
      throw changed();
    const page = await loadPage(target, signal, saved?.feed);
    if (page.state !== "ready") return { page, batch: null };
    if (saved && !sameAccess(saved.home, page.home)) throw changed();
    const current = {
      ...page,
      reader: id,
      batchKey: saved?.batchKey ?? {},
      deliveredAt: saved?.deliveredAt ?? Date.now(),
    };
    return { page: current, batch: { reader: id, page: current } };
  } catch (error) {
    return { page: failure(error, target), batch: null };
  }
}

function usePage() {
  const [page, show] = useState<Page>({ state: "loading" });
  const active = useRef<AbortController | null>(null);
  const batch = useRef<Batch | null | undefined>(undefined);
  const hide = useCallback(() => {
    active.current?.abort();
    active.current = null;
    show({ state: "loading" });
  }, []);
  const load = useCallback(
    async (route?: Route, resume = false) => {
      hide();
      if (document.hidden) return;
      if (!resume) batch.current = null;
      const target = route ?? parseRoute(window.location.search);
      if (!target) return show({ state: "error", error: "入口不完整，请从活动重新进入。" });
      replace(target);
      const request = (active.current = new AbortController());
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(22_000)]);
      const prior = resume ? batch.current : undefined;
      const { page: result, batch: next } = await readBatch(target, signal, prior);
      if (active.current !== request || request.signal.aborted) return;
      batch.current = next;
      if (result.state === "ready") replace(result.route);
      show(result);
    },
    [hide],
  );
  useEffect(() => {
    void load();
    const stop = subscribe(() => void load(undefined, true), hide);
    return () => {
      active.current?.abort();
      stop();
    };
  }, [hide, load]);
  return { page, show, load, batch };
}

export function useDiscovery() {
  const { page, show, load, batch } = usePage();
  const refresh = useCallback((): void => void load(), [load]);
  useEffect(() => {
    if (page.state === "ready")
      return observe(page, (error) => {
        batch.current = null;
        show(failure(error, page.route, page.back));
      });
  }, [page, batch, show]);
  function select(route: Route) {
    if (
      page.state === "ready" &&
      !recruitingRoute(route) &&
      page.route.via === route.via &&
      searchPath(page.route) === searchPath(route)
    ) {
      replace(route);
      const next = { ...page, route };
      if (batch.current) batch.current = { ...batch.current, page: next };
      show(next);
    } else void load(route);
  }
  return { page, refresh, select };
}
