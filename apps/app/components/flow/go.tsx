"use client";
import { navigateTo } from "@jiaoji/web-kit/lib/navigation";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { goLogin, landingFor, useSession } from "@jiaoji/web-kit/lib/session";

/** 仅处理登录与回跳，避免拿最近活动替换原邀请。 */
export function Go() {
  const router = useRouter();
  const { session, reload } = useSession();

  useEffect(() => {
    const target = landingFor(`${window.location.pathname}${window.location.search}`);
    if (session.state === "anonymous") return goLogin(target);
    if (session.state === "signed-in") navigateTo(router, target, "replace");
  }, [session, router]);

  if (session.state === "error")
    return (
      <main className="tp-full">
        <div className="tp-missing">
          <p role="alert">{session.message}</p>
          <button type="button" className="tp-primary" onClick={() => void reload()}>
            重试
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
