import { afterEach, expect, it, vi } from "vitest";
import { navigateTo, publicPath } from "../src/lib/navigation";

afterEach(() => vi.unstubAllGlobals());
it.each(["/", "/privacy", "/terms?from=login", "/p/sample", "/e/DEMO?src=qr#join"])(
  "公开路径 %s 可通过单一入口分流",
  (path) => {
    expect(publicPath(path)).toBe(true);
  },
);

it("同站跳转保留布局，不把活动列表当邀请链接", () => {
  const router = { push: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("window", { location: { pathname: "/events" } });
  navigateTo(router, "/organizer/123");
  navigateTo(router, "/events", "replace");
  expect(router.push).toHaveBeenCalledWith("/organizer/123");
  expect(router.replace).toHaveBeenCalledWith("/events");
});

it("跨站跳转保留查询串和替换历史语义", () => {
  const router = { push: vi.fn(), replace: vi.fn() };
  const location = { pathname: "/go", assign: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("window", { location });
  navigateTo(router, "/e/DEMO?src=qr#join", "replace");
  expect(location.replace).toHaveBeenCalledWith("/e/DEMO?src=qr#join");
  location.pathname = "/e/DEMO";
  navigateTo(router, "/me");
  expect(location.assign).toHaveBeenCalledWith("/me");
  expect(router.push).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});
