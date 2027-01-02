import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import { prepareMessage, submitIntroduction } from "../src/person-access";

const person = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  name: "林禾",
  handle: "linhe",
  tagline: "",
  tags: [],
};
const source = { eventId: randomUUID(), person, load: vi.fn() };
const fetcher = vi.fn();
const note = prepareMessage("能否聊聊沿河地图的标注？");

beforeEach(() => {
  source.load.mockReset();
  vi.stubGlobal("fetch", fetcher.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

it.each(["network", "unavailable", "upstream_failed", "rate_limited", "internal"] as const)(
  "发送前核对遇到 %s 不代替用户提交或宣称失效",
  async (code) => {
    const signal = new AbortController().signal;
    source.load.mockRejectedValueOnce(new ApiFailure(code, "来自服务的内部细节"));
    await expect(submitIntroduction(source, note, signal)).rejects.toMatchObject({
      message: "暂时无法核对这条推荐。\n本次申请没有发出，理由已保留。",
    });
    expect(source.load).toHaveBeenCalledExactlyOnceWith(
      person.id,
      person.recommendation_id,
      signal,
    );
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it.each(["unauthorized", "forbidden", "not_found", "gone", "conflict"] as const)(
  "核对已被拒绝 %s 时收起原资料，不再允许继续发送",
  async (code) => {
    source.load.mockRejectedValueOnce(new ApiFailure(code, "不带回过期内容"));
    await expect(
      submitIntroduction(source, note, new AbortController().signal),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it("推荐复核超时后返回的旧内容不能触发发送", async () => {
  const controller = new AbortController();
  source.load.mockImplementationOnce(async () => {
    controller.abort(new DOMException("超时", "TimeoutError"));
    return {};
  });
  await expect(submitIntroduction(source, note, controller.signal)).rejects.toMatchObject({
    message: "暂时无法核对这条推荐。\n本次申请没有发出，理由已保留。",
  });
  expect(fetcher).not.toHaveBeenCalled();
});
