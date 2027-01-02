"use client";

import { useEffect, useState } from "react";
import { landingFor } from "@jiaoji/web-kit/lib/session";
import { EntryTransition } from "./entry-transition";

export function LoginRedirect() {
  const [destination, setDestination] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnTo = landingFor(params.get("return_to"));
    const target = `/api/auth/login?return_to=${encodeURIComponent(returnTo)}`;
    setDestination(target);
    window.location.replace(target);
  }, []);

  return (
    <EntryTransition
      title="正在前往交集登录…"
      detail={destination ? "如果没有自动打开，请点下方按钮继续。" : "正在打开登录页面，请稍候。"}
    >
      {destination ? (
        <a className="entry-continue" href={destination}>
          继续登录
        </a>
      ) : null}
      <noscript>
        <p>请在浏览器中启用 JavaScript 后重试。</p>
      </noscript>
    </EntryTransition>
  );
}
