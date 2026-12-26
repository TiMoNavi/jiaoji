"use client";

import { useEffect } from "react";

export function LoginRedirect() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("return_to");
    const returnTo =
      requested?.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\")
        ? requested
        : "/go";
    window.location.replace(`/api/auth/login?return_to=${encodeURIComponent(returnTo)}`);
  }, []);

  return <main aria-live="polite">正在前往交集登录…</main>;
}
