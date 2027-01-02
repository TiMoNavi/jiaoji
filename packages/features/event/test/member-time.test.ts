import { expect, it } from "vitest";
import { openingTime } from "../src/member/time";

const clock = { as_of: "2031-09-16T03:00:00Z", time_zone: "Asia/Shanghai" };

it("同一天只写时分和开放，其他日期保留月日和时分", () => {
  expect(openingTime("2031-09-16T04:00:00Z", clock)).toBe("12:00 开放");
  expect(openingTime("2031-09-16T16:00:00Z", clock)).toBe("9/17 00:00");
  expect(openingTime("2031-12-31T15:59:00Z", clock)).toBe("12/31 23:59");
  expect(openingTime("2032-09-16T04:00:00Z", clock)).toBe("9/16 12:00");
});

it("按活动时区判定日期，不能用浏览器日期或 UTC 日期", () => {
  const midnight = { ...clock, as_of: "2031-09-15T23:30:00Z" };
  const start = "2031-09-16T00:30:00Z";
  expect(openingTime(start, midnight)).toBe("08:30 开放");
  expect(openingTime(start, { ...midnight, time_zone: "UTC" })).toBe("9/16 00:30");
});

it("没有明确开放时间时不猜时间", () => {
  expect(openingTime(null, clock)).toBe("待开放");
  expect(openingTime(undefined, clock)).toBe("待开放");
});
