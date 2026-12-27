"use client";
import { navigateTo } from "@jiaoji/web-kit/lib/navigation";
import { EntryTransition } from "./entry-transition";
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
      <EntryTransition title="暂时无法确认登录状态" detail={session.message} error>
        <button type="button" className="entry-continue" onClick={() => void reload()}>
          重试
        </button>
      </EntryTransition>
    );
  return <EntryTransition title="正在进入…" detail="正在确认登录状态，请稍候。" />;
}
