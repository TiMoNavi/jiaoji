"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** 开发用：每隔几秒刷新服务端渲染的页面，这样边聊边能看到页面长出来 */
export function LiveRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
