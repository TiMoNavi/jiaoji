import { afterEach, describe, expect, it, vi } from "vitest";
import { actionSender, request, onsitePeople } from "../src/manage/network";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("现场请求", () => {
  it("网络不明重试同一动作复用请求号，成功后下一次另开请求号", async () => {
    const send = actionSender();
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async () => Response.json({ kind: "lottery" }));
    vi.stubGlobal("fetch", fetcher);
    const draw = () => send("summer", "draw", "draw", { prize_id: "cup" });
    await expect(draw()).rejects.toThrow();
    await draw();
    await draw();
    const bodies = fetcher.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(bodies[0].request_id).toBeTruthy();
    expect(bodies[1].request_id).toBe(bodies[0].request_id);
    expect(bodies[2].request_id).not.toBe(bodies[1].request_id);
    expect(bodies[1].input).toEqual({ prize_id: "cup" });
  });
  it("工作人员只调用本板块的名单接口，撤权后不回退到管理名单", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ error: { code: "forbidden", message: "没有操作权限" } }, { status: 403 }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(onsitePeople("summer", "gate")).rejects.toThrow("没有操作权限");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith(
      "/api/events/summer/activities/gate/people",
      expect.objectContaining({ method: "GET" }),
    );
  });
});
describe("请求故障", () => {
  it("请求超时取消等待，不能把失败当空名单", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      (_url: string, options: RequestInit) =>
        new Promise((_, reject) => {
          options.signal?.addEventListener("abort", () => reject(new Error("timeout")));
        }),
    );
    const check = expect(request("/events/summer")).rejects.toThrow(/超时/);
    await vi.advanceTimersByTimeAsync(20_000);
    await check;
  });
});
