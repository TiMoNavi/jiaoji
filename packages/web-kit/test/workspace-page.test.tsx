import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspacePage } from "../src/components/flow/workspace-page";
import { LOGOUT_SIGNAL } from "../src/lib/session";

// 模拟同一份活动布局在切页和收到通知后重绘，保留真实的窗口事件和页面输出。
const layout = vi.hoisted(() => ({
  closed: undefined as boolean | undefined,
  effect: vi.fn<(mount: () => () => void) => void>(),
}));

vi.mock("react", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useEffect: layout.effect,
  useState: (initial: boolean) => [
    layout.closed ?? initial,
    (next: boolean) => {
      layout.closed = next;
    },
  ],
}));

vi.mock("../src/components/flow/shell", () => ({
  Shell: ({ children }: { children: ReactNode }) => (
    <>
      <aside>纸船主办方 · 3 人报名</aside>
      {children}
    </>
  ),
}));

function page(content: string) {
  return renderToStaticMarkup(<WorkspacePage>{content}</WorkspacePage>);
}

function storage(key: string | null, newValue: string | null) {
  window.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
}

beforeEach(() => {
  const location = { assign: vi.fn(), reload: vi.fn() };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { location }));
  vi.stubGlobal("fetch", vi.fn());
  vi.useFakeTimers();
});

afterEach(() => {
  layout.closed = undefined;
  layout.effect.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("另一个标签页确认退出后移除侧栏和管理内容，迟来的更新不能重新打开页面", () => {
  expect(page("纸船活动管理")).toContain("3 人报名");
  const unmount = layout.effect.mock.calls[0]![0]();
  storage(LOGOUT_SIGNAL, "123");
  const notice = page("纸船活动管理");
  expect(notice).not.toMatch(/纸船|3 人报名|aside/);
  expect(notice).toContain("退出登录");
  expect(notice).toContain('href="/events"');
  expect(page("迟到的名单")).toBe(notice);
  expect(window.location.assign).not.toHaveBeenCalled();
  expect(window.location.reload).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  unmount();
});

it("其他窗口更新头像、清除存储或删除通知时仍可正常切换活动页面", () => {
  expect(page("我的活动")).toContain("我的活动");
  const unmount = layout.effect.mock.calls[0]![0]();
  storage("jiaoji-avatar-v", "123");
  storage("jiaoji-account", "123");
  storage(null, null);
  storage(LOGOUT_SIGNAL, null);
  storage(LOGOUT_SIGNAL, "");
  const next = page("纸船活动管理");
  expect(next).toContain("3 人报名");
  expect(next).toContain("纸船活动管理");
  unmount();
});

it("离开活动布局后移除监听，不把之前的退出通知带到新页面", () => {
  page("我的活动");
  const unmount = layout.effect.mock.calls[0]![0]();
  unmount();
  storage(LOGOUT_SIGNAL, "123");
  expect(page("创建活动")).toContain("创建活动");
});
