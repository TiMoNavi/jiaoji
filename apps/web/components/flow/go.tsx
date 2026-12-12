"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { MyHome } from "@jiaoji/schema";
import { goLogin, hasProfile, landingFor, useSession } from "@/lib/session";
import { api } from "@/src/modules/event/api";

/**
 * 登录后、点首页“进入”后都先到这里，按身份决定去哪（规则见 lib/session.ts 的 landingFor）：
 * 没登录 → 进场页；第一次来 → 进场页（有邀请码一步）；有当前活动 → 活动首页或做画像；活动都结束了 → 活动列表。
 */
export function Go() {
  const router = useRouter();
  const { session } = useSession();

  useEffect(() => {
    if (session.state === "anonymous") return router.replace("/start");
    if (session.state !== "signed-in") return;
    // 有没有画像以服务器为准（本人发布过画像快照）；读不到时退回本机的记录
    const { events, account } = session;
    api<MyHome>("/me").then(
      (home) => router.replace(landingFor(events, home.profile_published_at !== null)),
      () => router.replace(landingFor(events, hasProfile(account.id))),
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
