import { afterEach, expect, it, vi } from "vitest";
import { reportCsv } from "../src";

function intercept() {
  const browser = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", browser);
  return browser;
}
afterEach(() => {
  vi.unstubAllGlobals();
});

it("只向同源发起不缓存的明细请求，编码活动和表名，并带上超时与取消信号", async () => {
  const response = new Response("姓名,班级", {
    headers: { "Content-Type": "text/csv; charset=utf-8" },
  });
  const browser = intercept().mockResolvedValue(response);
  const controller = new AbortController();
  const file = await reportCsv("a/b", "签到 2", controller.signal);
  expect(await file.text()).toBe("姓名,班级");
  const [url, options] = browser.mock.calls[0]!;
  expect(url).toBe("/api/reports/events/a%2Fb/export?table=" + encodeURIComponent("签到 2"));
  expect(options).toMatchObject({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
  controller.abort();
  expect(options?.signal?.aborted).toBe(true);
});

it.each([
  [401, "unauthorized"],
  [403, "forbidden"],
  [404, "not_found"],
  [410, "gone"],
  [503, "unavailable"],
] as const)("明细状态 %i 给出 %s，不把错误页面下载成 CSV", async (status, code) => {
  intercept().mockResolvedValue(
    Response.json({ error: { code, message: "示例提示" } }, { status }),
  );
  await expect(reportCsv("event", "报名表")).rejects.toMatchObject({ code });
});

it("登录页、错误内容类型、断网或取消都不能生成导出文件", async () => {
  const browser = intercept()
    .mockResolvedValueOnce(
      new Response("<p>登录页</p>", { headers: { "Content-Type": "text/html" } }),
    )
    .mockRejectedValueOnce(new Error("disconnected"));
  await expect(reportCsv("event", "报名表")).rejects.toMatchObject({ code: "unavailable" });
  await expect(reportCsv("event", "报名表")).rejects.toMatchObject({ code: "network" });
  const aborted = AbortSignal.abort();
  await expect(reportCsv("event", "报名表", aborted)).rejects.toMatchObject({ code: "network" });
  expect(browser).toHaveBeenCalledTimes(2);
});
