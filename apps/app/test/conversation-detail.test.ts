import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { conversationDetail } from "../lib/conversation-detail";

const member = randomUUID(),
  event = randomUUID(),
  thread = randomUUID(),
  source = randomUUID();
const signal = new AbortController().signal;
const request = vi.fn();
const load = (id?: string) => conversationDetail(member, event, thread, id, signal);

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

it("新卡用原场和请求号，老卡只带其本身的会话编号", async () => {
  const expected = { brief: { id: member } };
  request
    .mockResolvedValueOnce(Response.json(expected))
    .mockResolvedValueOnce(Response.json(expected));
  expect(await load(source)).toEqual(expected);
  expect(await load()).toEqual(expected);
  const base = "/api/match/people/" + member;
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    base + "?event_id=" + event + "&recommendation_id=" + source,
    base + "?conversation=" + thread,
  ]);
  for (const [, init] of request.mock.calls) expect(init.cache).toBe("no-store");
});

it.each(["", "other", thread + "&event_id=" + event])("无效推荐号 %s 不查其他来源", async (id) => {
  await expect(load(id)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it.each([{ id: randomUUID() }, { id: member, recommendation_id: randomUUID() }])(
  "错人或换版时丢弃响应",
  async (brief) => {
    request.mockResolvedValueOnce(Response.json({ brief }));
    await expect(load(source)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("原卡失效后不尝试读取更新的推荐", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(load(source)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
