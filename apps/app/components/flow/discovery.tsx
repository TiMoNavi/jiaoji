"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DiscoverPage } from "@jiaoji/feature-discovery/discover";
import { FindNavigation } from "@jiaoji/feature-discovery/find-handoff";
import { InboxPanel } from "./inbox-page";
import { FindPlanet } from "./find-planet";

export function Discovery() {
  const [destination, navigate] = useState<string>();
  const router = useRouter();
  useEffect(() => {
    if (!destination) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // 首次加载路由也保留同一个星球画面，直到下一页接管。这里不请求名单。
    const timer = window.setTimeout(() => router.push(destination), reduced ? 0 : 240);
    return () => window.clearTimeout(timer);
  }, [destination, router]);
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
