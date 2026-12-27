import { useCallback, useEffect, useRef, useState } from "react";
import { currentHome, failure, loadPage, type Page, type Ready } from "./load";
import { canRecruit, canTalk, type Home } from "./choices";
import { discoverLink, parseRoute, type Route } from "./route";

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

function sameAccess(before: Home, after: Home) {
  return (
    before.phase_version === after.phase_version &&
    before.current_phase === after.current_phase &&
    before.ended === after.ended &&
    before.profile.state === after.profile.state &&
    before.recommend.state === after.recommend.state &&
    canTalk(before) === canTalk(after) &&
    canRecruit(before) === canRecruit(after) &&
    before.slots.every((slot, index) => slot.status === after.slots[index]?.status)
  );
}

// 只轮询活动状态，不自动消耗发现或队内找人的新一批曝光。
function observe(page: Ready, refresh: () => void, fail: (error: unknown) => void) {
  const controller = new AbortController();
  let timer: number;
  function schedule(home: Home) {
    const { delay, reload } = nextCheck({ ...page, home });
    timer = window.setTimeout(reload ? refresh : check, delay);
  }
  async function check() {
    const { signal } = controller;
    try {
      const latest = await currentHome(
        page.route.event,
        AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      );
      if (signal.aborted) return;
      if (!sameAccess(page.home, latest)) refresh();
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

function usePage() {
  const [page, show] = useState<Page>({ state: "loading" });
  const active = useRef<AbortController | null>(null);
  const hide = useCallback(() => {
    active.current?.abort();
    active.current = null;
    show({ state: "loading" });
  }, []);
  const load = useCallback(
    async (route?: Route) => {
      hide();
      if (document.hidden) return;
      const target = route ?? parseRoute(window.location.search);
      if (!target) return show({ state: "error", error: "入口不完整，请从活动重新进入。" });
      replace(target);
      const request = (active.current = new AbortController());
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(22_000)]);
      const result = await loadPage(target, signal);
      if (active.current !== request || request.signal.aborted) return;
      if (result.state === "ready") replace(result.route);
      show(result);
    },
    [hide],
  );
  useEffect(() => {
    const refresh = () => void load();
    refresh();
    const stop = subscribe(refresh, hide);
    return () => {
      active.current?.abort();
      stop();
    };
  }, [hide, load]);
  return { page, show, load };
}

export function useDiscovery() {
  const { page, show, load } = usePage();
  const refresh = useCallback(() => void load(), [load]);
  useEffect(() => {
    if (page.state === "ready")
      return observe(page, refresh, (error) => show(failure(error, page.route, page.back)));
  }, [page, refresh, show]);
  function select(route: Route) {
    if (
      page.state === "ready" &&
      route.via !== "team" &&
      page.route.via === route.via &&
      page.route.direction === route.direction
    ) {
      replace(route);
      show({ ...page, route });
    } else void load(route);
  }
  return { page, refresh, select };
}
