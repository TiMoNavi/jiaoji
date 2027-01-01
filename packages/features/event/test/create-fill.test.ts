import { expect, it } from "vitest";
import { applyFill, blank, missing } from "../src/create-event/model";

it("只说了哪天就填好日期、空着时刻，提醒本人补时间", () => {
  const form = applyFill(blank(), { title: "摄影比赛", day: "2027-01-10", capacity: 50 });
  expect(form).toMatchObject({ mode: "fixed", date: "2027-01-10", from: "", until: "" });
  expect(missing(form).map(({ field }) => field)).toContain("time");
});

it("时段按大概填的照样填好，并记下哪几项要提醒", () => {
  const form = applyFill(blank(), {
    day: "2027-01-02",
    starts_at: "2027-01-02T14:00:00+08:00",
    ends_at: "2027-01-02T17:00:00+08:00",
    template_id: "casual",
    rough: ["time"],
  });
  expect(form).toMatchObject({
    date: "2027-01-02",
    from: "14:00",
    until: "17:00",
    rough: ["time"],
    step: 2,
  });
  expect(applyFill(form, { title: "桌游局" }).rough).toBeUndefined();
});
