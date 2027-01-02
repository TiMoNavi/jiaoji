import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { api, ApiFailure } from "@jiaoji/api-client";
import {
  advance,
  initialDeck,
  restore,
  skipDeparture,
  type Deck,
} from "../src/discover/deck-state";
import { cardSkips } from "../src/discover/hand";

vi.mock("@jiaoji/api-client", async (original) => ({ ...(await original()), api: vi.fn() }));
const request = vi.mocked(api);
const event = randomUUID();
const people: DiscoveryPerson[] = Array.from({ length: 6 }, (_, index) => ({
  id: randomUUID(),
  recommendation_id: randomUUID(),
  display_name: "成员" + index,
  kind: "help",
  reason: "做过纸桥",
}));
const path = (index: number) =>
  "/match/events/" + event + "/recommendations/" + people[index]!.recommendation_id + "/reaction";
const saved = { reaction: "skip" };
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
afterEach(() => {
  vi.resetAllMocks();
});

function setup() {
  const batch = {};
  const skips = cardSkips(event, people, batch);
  let deck: Deck = initialDeck;
  const advanceTo = (index: number, action: "want" | "skip" | "defer" = "skip") => {
    void skips.saveLast(deck);
    deck = advance(deck, people[index]!.id, action);
  };
  const undo = (index: number) => {
    deck = restore(deck, people[index]!.id);
  };
  const flush = () => {
    const result = skips.commit(deck);
    deck = result.next;
    return result.pending;
  };
  return { advanceTo, flush, undo, read: () => deck, batch };
}

function waiting() {
  let finish!: (value: unknown) => void;
  const result = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  return { result, finish };
}

it("连跳五人后携原话去星球，等最后一位和未回执的第四位，双击不重复提交或跳转", async () => {
  const desk = setup();
  const fourth = waiting();
  const fifth = waiting();
  request.mockImplementation(async (url) =>
    url === path(3) ? fourth.result : url === path(4) ? fifth.result : saved,
  );
  for (let i = 0; i < 5; i++) desk.advanceTo(i);
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(4);
  const gate = skipDeparture();
  const visit = vi.fn();
  const problem = vi.fn();
  gate.start(desk.flush, () => visit("会做定位模块的人"), problem);
  gate.start(desk.flush, () => visit("别的原话"), problem);
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(5);
  expect(request).toHaveBeenLastCalledWith(path(4), "POST", saved, expect.any(AbortSignal));
  expect(desk.read().last).toBeUndefined();
  desk.undo(4);
  expect(desk.read().seen).toHaveLength(5);
  fifth.finish(saved);
  await settle();
  expect(visit).not.toHaveBeenCalled();
  fourth.finish(saved);
  await settle();
  gate.start(desk.flush, visit, problem);
  expect(visit).toHaveBeenCalledExactlyOnceWith("会做定位模块的人");
  expect(problem).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(5);
});

it("三连跳提示去星球时失败留在原页，重试只提交未收到回执的人，保留查询", async () => {
  const desk = setup();
  const gate = skipDeparture();
  const visit = vi.fn();
  const problem = vi.fn();
  request
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce(saved)
    .mockRejectedValueOnce(new Error("断网"))
    .mockResolvedValueOnce(saved);
  for (let i = 0; i < 3; i++) desk.advanceTo(i);
  expect(desk.read().nudge).toBe(true);
  const retry = () => gate.start(desk.flush, () => visit("会搭纸桥的人"), problem);
  retry();
  await settle();
  expect(visit).not.toHaveBeenCalled();
  expect(problem).toHaveBeenCalledExactlyOnceWith("retry");
  retry();
  await settle();
  expect(request.mock.calls.map((call) => call[0])).toEqual([path(0), path(1), path(2), path(2)]);
  expect(visit).toHaveBeenCalledExactlyOnceWith("会搭纸桥的人");
});

it("撤回上一次左滑后直接进入，无跳过时长按不需要异步等待", () => {
  const desk = setup();
  desk.advanceTo(0);
  desk.undo(0);
  const visit = vi.fn();
  const gate = skipDeparture();
  gate.start(desk.flush, visit, vi.fn());
  gate.start(desk.flush, visit, vi.fn());
  expect(visit).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});

it("来件暂放可在本地撤回，离开时只保存之前的推荐左滑", async () => {
  request.mockResolvedValue(saved);
  const desk = setup();
  desk.advanceTo(0);
  desk.advanceTo(1, "defer");
  desk.undo(1);
  expect(desk.read().seen).toEqual([people[0]!.id]);
  await desk.flush();
  expect(request).toHaveBeenCalledExactlyOnceWith(path(0), "POST", saved, expect.any(AbortSignal));
});

it("离开原场或继续刷时取消旧跳转，恢复同批后不会重复保存已成功的跳过", async () => {
  const desk = setup();
  const gate = skipDeparture();
  const first = waiting();
  request.mockReturnValueOnce(first.result);
  const visit = vi.fn();
  const problem = vi.fn();
  desk.advanceTo(0);
  gate.start(desk.flush, visit, problem);
  gate.cancel();
  first.finish(saved);
  await settle();
  expect(visit).not.toHaveBeenCalled();
  expect(problem).not.toHaveBeenCalled();
  const same = cardSkips(event, people, desk.batch);
  await same.saveLast(advance(initialDeck, people[0]!.id, "skip"));
  expect(desk.flush()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
});

it("保存跳过成功但原话交接失败时允许点搜索再进，不重发跳过", async () => {
  request.mockResolvedValue(saved);
  const desk = setup();
  desk.advanceTo(0);
  const gate = skipDeparture();
  const search = vi.fn();
  gate.start(desk.flush, () => false, vi.fn());
  await settle();
  gate.start(desk.flush, search, vi.fn());
  expect(search).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(1);
});

it("最后一位已收到回执但先前的跳过失败时，仅重试先前那人", async () => {
  const desk = setup();
  request.mockRejectedValueOnce(new Error("断网")).mockResolvedValue(saved);
  desk.advanceTo(0);
  desk.advanceTo(1);
  expect(await desk.flush()).toBe("retry");
  expect(await desk.flush()).toBe("saved");
  expect(desk.flush()).toBeUndefined();
  expect(request.mock.calls.map((call) => call[0])).toEqual([path(0), path(1), path(0)]);
});

it.each(["conflict", "forbidden", "not_found", "gone", "unauthorized"] as const)(
  "跳过的推荐已失效（%s），仅主动刷新本场，不转发旧问题或重发失效推荐",
  async (code) => {
    const desk = setup();
    const gate = skipDeparture();
    const visit = vi.fn();
    const problem = vi.fn();
    const refresh = vi.fn();
    request.mockRejectedValueOnce(new ApiFailure(code, "本场情况有变，请刷新后重新找人"));
    desk.advanceTo(0);
    gate.start(desk.flush, () => visit("会做纸桥的人"), problem);
    await settle();
    expect(problem).toHaveBeenCalledExactlyOnceWith("stale");
    expect(desk.read().last).toBeUndefined();
    expect(refresh).not.toHaveBeenCalled();
    gate.start(desk.flush, refresh, problem);
    await settle();
    expect(problem.mock.calls).toEqual([["stale"], ["stale"]]);
    expect(visit).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    gate.reload(refresh);
    gate.reload(refresh);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("前一张已失效时也不因最后一张保存成功就带着问题离开", async () => {
  const desk = setup();
  request.mockRejectedValueOnce(new ApiFailure("conflict", "已失效")).mockResolvedValue(saved);
  desk.advanceTo(0);
  desk.advanceTo(1);
  await settle();
  expect(await desk.flush()).toBe("stale");
  const same = cardSkips(event, people, desk.batch);
  expect(await same.saveLast(advance(initialDeck, people[0]!.id, "skip"))).toBe("stale");
  expect(request.mock.calls.map((call) => call[0])).toEqual([path(0), path(1)]);
});

it("网络或暂时无法核对时只重试没有收到确认的推荐", async () => {
  const desk = setup();
  request
    .mockResolvedValueOnce(saved)
    .mockRejectedValueOnce(new ApiFailure("unavailable", "暂时无法核对"))
    .mockResolvedValue(saved);
  desk.advanceTo(0);
  desk.advanceTo(1);
  expect(await desk.flush()).toBe("retry");
  expect(await desk.flush()).toBe("saved");
  expect(request.mock.calls.map((call) => call[0])).toEqual([path(0), path(1), path(1)]);
});

it("已送达的申请不能撤回成未发送，下一张只提交前一次左滑", async () => {
  request.mockResolvedValue(saved);
  const desk = setup();
  desk.advanceTo(0);
  desk.advanceTo(1, "want");
  desk.undo(1);
  expect(desk.read().seen).toEqual([people[0]!.id, people[1]!.id]);
  await desk.flush();
  expect(request).toHaveBeenCalledExactlyOnceWith(path(0), "POST", saved, expect.any(AbortSignal));
});
