"use client";

import { useEffect } from "react";
import { landingFor } from "@jiaoji/web-kit/lib/session";

export function LoginRedirect() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnTo = landingFor(params.get("return_to"));
    window.location.replace(`/api/auth/login?return_to=${encodeURIComponent(returnTo)}`);
  }, []);

  return <main aria-live="polite">正在前往交集登录…</main>;
}
