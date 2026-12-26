"use client";
import { navigateTo } from "@jiaoji/web-kit/lib/navigation";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { MyHome } from "@jiaoji/schema";
import { goLogin, hasProfile, landingFor, useSession } from "@jiaoji/web-kit/lib/session";
import { api } from "@jiaoji/api-client";

/**
 * 登录后、点首页“进入”后都先到这里，按身份决定去哪（规则见 lib/session.ts 的 landingFor）：
 * 没登录 → 交集登录页；登录后按身份分流到首次进场、当前活动或活动列表。
 */
export function Go() {
  const router = useRouter();
  const { session } = useSession();

  useEffect(() => {
    if (session.state === "anonymous") return goLogin("/go");
    if (session.state !== "signed-in") return;
    // 有没有画像以服务器为准（本人发布过画像快照）；读不到时退回本机的记录
    const { events, account } = session;
    api<MyHome>("/me").then(
      (home) =>
        navigateTo(router, landingFor(events, home.profile_published_at !== null), "replace"),
      () => navigateTo(router, landingFor(events, hasProfile(account.id)), "replace"),
    );
  }, [session, router]);

  if (session.state === "error")
    return (
      <main className="tp-full">
        <div className="tp-missing">
          <p>{session.message}</p>
          <button type="button" className="tp-primary" onClick={() => goLogin("/go")}>
            重新登录
          </button>
        </div>
      </main>
    );
  return (
    <main className="tp-full">
      <div className="tp-missing">
        <p role="status">正在进入…</p>
      </div>
    </main>
  );
}
