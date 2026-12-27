"use client";

import { loginUrl } from "@jiaoji/api-client";
import { useLogout } from "@jiaoji/web-kit/lib/session";
import { LogoutNotice } from "@jiaoji/web-kit/components/flow/shell";

export function Header() {
  const { pending, leave } = useLogout("/events");
  return (
    <>
      <LogoutNotice />
      <header className="ap-header">
        <a href="/events" className="ap-brand">
          <i aria-hidden="true" />
          交集
        </a>
        <nav>
          <a href="/events">我的活动</a>
          <a href="/organizer/new">创建活动</a>
          <button type="button" disabled={pending} onClick={leave}>
            {pending ? "正在退出…" : "退出"}
          </button>
        </nav>
      </header>
    </>
  );
}

export function LoginPrompt({ returnTo }: { returnTo: string }) {
  return (
    <div className="ap-card ap-center">
      <h1>请先登录</h1>
      <p className="ap-hint">登录后可以创建活动、报名和管理成员。</p>
      <a className="ev-primary" href={loginUrl(returnTo)}>
        登录
      </a>
    </div>
  );
}
