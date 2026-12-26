"use client";

import { api, loginUrl } from "@jiaoji/api-client";

export function Header() {
  async function logout() {
    await api("/auth/logout", "POST").catch(() => null);
    window.location.assign("/events");
  }
  return (
    <header className="ap-header">
      <a href="/events" className="ap-brand">
        <i aria-hidden="true" />
        交集
      </a>
      <nav>
        <a href="/events">我的活动</a>
        <a href="/organizer/new">创建活动</a>
        <button type="button" onClick={logout}>
          退出
        </button>
      </nav>
    </header>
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
