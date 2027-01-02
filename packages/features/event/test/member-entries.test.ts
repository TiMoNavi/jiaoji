import { randomUUID } from "node:crypto";
import { resolveEventSettings, widgetIds } from "@jiaoji/schema";
import { expect, test } from "vitest";
import { entryChoices, entryKey, type EntryActivity } from "../src/manage/entries-model";

function source(title: string, open = true): EntryActivity {
  return { kind: "schedule", id: randomUUID(), title, open };
}

test("入口与步骤共用真实实例及旧组件，按实例顺序排列，保留关闭项给主办方设置", () => {
  const morning = source("上午场");
  const afternoon = source("下午场", false);
  const settings = resolveEventSettings({
    entrances: { order: [afternoon.id, "plaza", morning.id] },
  });
  const rows = entryChoices(settings, [morning, afternoon, { ...morning, id: "invalid" }]);
  expect(rows.slice(0, 3).map(entryKey)).toEqual([afternoon.id, "plaza", morning.id]);
  expect(rows[0]).toMatchObject({ open: false, title: "下午场" });
  expect(rows).toHaveLength(2 + widgetIds.length);
});

test("同类小组件各自有入口，旧默认项移交给新实例，关闭设置不能让旧入口重现", () => {
  const first = { id: randomUUID(), kind: "icebreaker" as const, title: "互相介绍", open: false };
  const second = { ...first, id: randomUUID(), title: "找共同点", open: true };
  const settings = resolveEventSettings({
    entrances: { widgets: [first, second], order: [second.id, first.id], hidden: ["feedback"] },
  });
  const rows = entryChoices(settings, []);
  expect(rows.filter((item) => item.kind === first.kind)).toEqual([second, first]);
  expect(rows.find((item) => item.kind === "feedback")?.open).toBe(false);
});
