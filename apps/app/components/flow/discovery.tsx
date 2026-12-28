"use client";
import { useEffectEvent, useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DiscoverPage } from "@jiaoji/feature-discovery/discover";
import { FindNavigation } from "@jiaoji/feature-discovery/find-handoff";
import { InboxPanel } from "./inbox-page";
import { FindPlanet } from "./find-planet";

export function Discovery() {
  const [destination, navigate] = useState<string>();
  const router = useRouter();
  const push = useEffectEvent((path: string) => router.push(path));
  useLayoutEffect(() => {
    if (!destination) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // 首次加载路由也保留同一个星球画面，直到下一页接管。这里不请求名单。
    const timer = window.setTimeout(() => push(destination), reduced ? 0 : 240);
    return () => {
      window.clearTimeout(timer);
      // Next 会保留停用页面的状态。离开时清掉过场，防止历史返回又跳回星球。
      navigate(undefined);
    };
  }, [destination]);
  return (
    <FindNavigation value={navigate}>
      <div inert={!!destination}>
        <DiscoverPage renderInbox={(props) => <InboxPanel {...props} />} />
      </div>
      {destination && (
        <div className="find-transition" inert>
          <div className="find-stage" data-mode="planet">
            <FindPlanet />
          </div>
        </div>
      )}
    </FindNavigation>
  );
}
