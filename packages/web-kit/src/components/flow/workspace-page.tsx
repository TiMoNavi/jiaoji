"use client";

import type { ReactNode } from "react";
import { Shell, type ShellPage } from "./shell";

export { useOrganizerMemberCount } from "./organizer-count";

/**
 * 活动相关页面（我的活动、办活动、管理活动）放进和对话、找人同一个工作台壳：同一个侧栏，手机上同一个抽屉。
 * 壳放在布局里，切页时不重新挂载；页面内容自己滚动，壳不动。
 */
export function WorkspacePage({ children }: { children: ReactNode }) {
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
