import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { originalWidgetId, type WidgetInstance } from "@jiaoji/schema";
import { retiredWidgets } from "../src/service/widget-instances";

const original: WidgetInstance = {
  id: originalWidgetId("feedback"),
  kind: "feedback",
  title: "交流结束",
  open: true,
};
const next: WidgetInstance = { ...original, id: randomUUID(), title: "第二天" };
const before = { settings: {}, retiredWidgetIds: [] };

it("改名、补上旧编号和关闭都能保留记录，删除后同名新入口不接旧答卷", () => {
  const saved = { entrances: { widgets: [{ ...original, title: "第一天", open: false }, next] } };
  expect(retiredWidgets(before, saved)).toEqual([]);
  const removed = { entrances: { widgets: [next] } };
  const retiredWidgetIds = retiredWidgets({ ...before, settings: saved }, removed)!;
  expect(retiredWidgetIds).toEqual([original.id]);
  const current = { settings: removed, retiredWidgetIds };
  expect(() => retiredWidgets(current, saved)).toThrow("失效");
  expect(() =>
    retiredWidgets(current, { entrances: { widgets: [{ ...next, kind: "icebreaker" }] } }),
  ).toThrow("失效");
  expect(retiredWidgets(current, { entrances: { widgets: [], removed: ["feedback"] } })).toEqual([
    original.id,
    next.id,
  ]);
  expect(retiredWidgets(current, undefined)).toBeUndefined();
});
