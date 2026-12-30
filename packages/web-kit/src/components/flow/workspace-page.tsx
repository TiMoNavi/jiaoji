"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LOGOUT_SIGNAL } from "../../lib/session";
import { Shell, type ShellPage } from "./shell";

export { useOrganizerMemberCount } from "./organizer-count";

/**
 * 活动相关页面（我的活动、办活动、管理活动）放进和对话、找人同一个工作台壳：同一个侧栏，手机上同一个抽屉。
 * 壳放在布局里，切页时不重新挂载；页面内容自己滚动，壳不动。
 */
export function WorkspacePage({ children }: { children: ReactNode }) {
  const [loggedOut, setLoggedOut] = useState(false);
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === LOGOUT_SIGNAL && event.newValue) setLoggedOut(true);
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // 卸载侧栏和活动页，让旧请求和更新订阅一起结束。由本人打开新页面重新核对账号。
  if (loggedOut)
    return (
      <main className="ev ev-empty">
        <h1 className="ev-empty-title">活动工作台已关闭</h1>
        <p role="status">你已在另一个页面退出登录。请重新登录后查看活动。</p>
        <a className="ev-primary" href="/events">
          重新进入我的活动
        </a>
      </main>
    );

  // 活动相关的页面都在侧栏的“活动”下面
  const current: ShellPage = "events";
  return (
    <Shell current={current}>
      <div className="tp-page ev ap">
        <main className="ap-main">{children}</main>
      </div>
    </Shell>
  );
}
