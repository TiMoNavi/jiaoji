import { expect, test } from "vitest";
import {
  EMPTY_EVENT_INFO,
  missingForPublish,
  waitlistEnabled,
  EventEdit,
  EventStatus,
  MemberState,
  CancelEvent,
  creationGroups,
  startingTemplates,
  joinOptions,
  EventAutofill,
} from "../src";

test("显式选择时间、地点待定即可发布，介绍可以不填", () => {
  const pending = EventEdit.parse({ title: "星灯工坊", time_pending: true, location: "地点待定" });
  expect(missingForPublish({ ...EMPTY_EVENT_INFO, ...pending })).toEqual([]);
  expect(missingForPublish(EMPTY_EVENT_INFO)).toEqual(["名称", "开始时间", "结束时间", "地点"]);
  expect(EventAutofill.parse({ title: "星灯工坊" })).toEqual({ title: "星灯工坊" });
});
test("有上限时默认候补，主办方可以关闭", () => {
  expect(waitlistEnabled({ capacity: 1 })).toBe(true);
  expect(waitlistEnabled({ capacity: null, waitlist_enabled: true })).toBe(false);
  expect(waitlistEnabled({ capacity: 1, waitlist_enabled: false })).toBe(false);
  expect(MemberState.parse("waitlisted")).toBe("waitlisted");
});
test("取消活动必须单独确认", () => {
  expect(EventStatus.parse("cancelled")).toBe("cancelled");
  expect(CancelEvent.safeParse({ reason: "下雨" }).success).toBe(false);
  expect(CancelEvent.parse({ confirm: true })).toEqual({ confirm: true });
});
test("每份模板都能从一张类型卡进入，参加者按钮与谁能来一一对应", () => {
  expect(
    creationGroups()
      .flatMap((group) => group.templates.map((t) => t.id))
      .sort(),
  ).toEqual(startingTemplates.map((t) => t.id).sort());
  expect(Object.values(joinOptions).map((option) => option.button)).toEqual([
    "报名",
    "申请参加",
    "核对名单并报名",
  ]);
});
