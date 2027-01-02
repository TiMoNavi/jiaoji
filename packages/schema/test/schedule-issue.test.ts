import { it, expect } from "vitest";
import { scheduleIssue, eventTemplate, type EventPhase } from "../src/index";
const slot: EventPhase = { id: "walk", label: "写生", goal: "自由交流", period: "live" };
const empty = { starts_at: null, ends_at: null };
const window = { starts_at: "2030-09-10T03:00:00Z", ends_at: "2030-09-10T05:00:00Z" };

it("手动办场接受一至十二段，同名编号、仅有一端时间和超限均拒绝", () => {
  const manual = { ...empty, untimed: true };
  const steps = Array.from({ length: 12 }, (_, i) => ({ ...slot, id: "p" + i }));
  expect(scheduleIssue([slot], "custom", manual)).toBeUndefined();
  expect(scheduleIssue(steps, "custom", manual)).toBeUndefined();
  expect(scheduleIssue(steps.concat(slot), "custom", manual)).toContain("12");
  expect(scheduleIssue([slot, slot], "custom", manual)).toContain("重复");
  expect(scheduleIssue([slot], "custom", empty)).toContain("请先填写");
  expect(scheduleIssue([{ ...slot, starts_at: window.starts_at }], "custom", manual)).toContain(
    "清空",
  );
  expect(scheduleIssue([{ ...slot, starts_at: window.starts_at }], "custom", window)).toContain(
    "补齐",
  );
});

it("重排不修改时间，时间倒挂会指明哪一步", () => {
  const before: EventPhase = { ...slot, id: "welcome", period: "before", until: window.starts_at };
  const live = { ...slot, starts_at: window.starts_at, until: window.ends_at };
  expect(scheduleIssue([before, live], "academy", window)).toBeUndefined();
  expect(scheduleIssue([live, before], "academy", window)).toContain("时间比前面的步骤早");
  expect(before.until).toBe(window.starts_at);
  expect(eventTemplate("hackathon").evidenceByLayout).toBe(true);
  expect(eventTemplate("forum").evidenceByLayout).not.toBe(true);
});

it("时间待定保留未定时的步骤，不能混入固定时间或手动推进", () => {
  const pending = { ...empty, time_pending: true };
  expect(scheduleIssue([slot], "custom", pending)).toBeUndefined();
  expect(scheduleIssue([{ ...slot, until: window.ends_at }], "custom", pending)).toContain("清空");
  expect(scheduleIssue([slot], "custom", { ...pending, untimed: true })).toContain("不能同时");
  expect(scheduleIssue([slot], "custom", { ...pending, ...window })).toContain("不能同时");
});
