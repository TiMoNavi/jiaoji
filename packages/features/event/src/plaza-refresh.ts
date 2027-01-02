import { useEffect, useEffectEvent } from "react";

/** 跨页回来或同页处理举报后，重新向服务器确认本场仍可读的内容。 */
export function usePlazaRefresh(
  eventId: string,
  reload: (accountChanged: boolean) => void,
  watchPosts = true,
) {
  const refresh = useEffectEvent(reload);
  useEffect(() => {
    function visible() {
      if (document.visibilityState === "visible") refresh(false);
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) refresh(true);
    }
    function hidden(event: Event) {
      if (watchPosts && event instanceof CustomEvent && event.detail?.eventId === eventId)
        refresh(false);
    }
    const account = () => refresh(true);
    window.addEventListener("pageshow", restored);
    window.addEventListener("jiaoji-account", account);
    window.addEventListener("jiaoji-post-hidden", hidden);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("jiaoji-account", account);
      window.removeEventListener("jiaoji-post-hidden", hidden);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [eventId, watchPosts]);
}
