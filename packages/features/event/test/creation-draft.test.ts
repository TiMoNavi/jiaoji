import { expect, it } from "vitest";
import { toFormState } from "../src/form-state";
import { suggestCopy } from "../src/create-event/builder";
import { reviewedCopy } from "../src/create-event/suggestion";

it("仅采用核对过的介绍字段，保留原来填写的事实、关键词和报名设置", () => {
  const initial = {
    ...toFormState(null),
    title: "原名",
    keywords: "手绘 折纸",
    description: "原来介绍",
    location: "展厅",
    starts: "2030-09-21T09:00",
    capacity: "45",
    fee: "免费",
    join_policy: "approval" as const,
  };
  const fields = reviewedCopy(initial, {
    title: "纸桥",
    location: "改地点",
    capacity: "200",
    fee: "收费",
    join_policy: "open",
    starts_at: "明天",
  });
  expect({ ...initial, ...suggestCopy(fields) }).toEqual({ ...initial, title: "纸桥" });
});
