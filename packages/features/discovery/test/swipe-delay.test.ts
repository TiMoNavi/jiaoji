import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { swipeDelay } from "../src/swipe/delay";

function person(display_name: string): DiscoveryPerson {
  return {
    id: randomUUID(),
    display_name,
    kind: "help",
    reason: "会做手环电源板",
    recommendation_id: randomUUID(),
  };
}

const first = person("乔木");
const second = person("知遥");
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("4 秒内撤回不通知，对方未收到，定时器不能再补发", () => {
  const delay = swipeDelay();
  const send = vi.fn();
  expect(delay.start(first, send)).toBe(true);
  vi.advanceTimersByTime(3999);
  expect(send).not.toHaveBeenCalled();
  expect(delay.clear()).toBe(first);
  delay.flush();
  vi.advanceTimersByTime(4001);
  expect(send).not.toHaveBeenCalled();
  expect(delay.clear()).toBeUndefined();
});

it("到 4 秒才发，清除和下一次滑动不能重复提交", () => {
  const delay = swipeDelay();
  const send = vi.fn();
  delay.start(first, send);
  vi.advanceTimersByTime(3999);
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(send).toHaveBeenCalledExactlyOnceWith(first);
  expect(delay.clear()).toBeUndefined();
  delay.flush();
  expect(send).toHaveBeenCalledTimes(1);
});

it("右滑紧接左滑，上一人立即收到，不会写给跳过的人", () => {
  const delay = swipeDelay();
  const send = vi.fn();
  delay.start(first, send);
  vi.advanceTimersByTime(850);
  delay.flush();
  expect(send).toHaveBeenCalledExactlyOnceWith(first);
  delay.flush();
  vi.advanceTimersByTime(4000);
  expect(send).toHaveBeenCalledTimes(1);
});

it("连续右滑，立即发给上一人，撤回只影响当前人", () => {
  const delay = swipeDelay();
  const send = vi.fn();
  delay.start(first, send);
  vi.advanceTimersByTime(3500);
  delay.start(second, send);
  expect(send).toHaveBeenCalledExactlyOnceWith(first);
  vi.advanceTimersByTime(1000);
  expect(delay.clear()).toBe(second);
  vi.advanceTimersByTime(4000);
  expect(send).toHaveBeenCalledTimes(1);
});

it("同一张卡误触两次不抢发，不重复计时", () => {
  const delay = swipeDelay();
  const send = vi.fn();
  delay.start(first, send);
  vi.advanceTimersByTime(3900);
  expect(delay.start({ ...first }, send)).toBe(false);
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(send).toHaveBeenCalledExactlyOnceWith(first);
});
