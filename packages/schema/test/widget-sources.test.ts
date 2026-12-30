import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  EventEntrances,
  widgetId,
  widgetEntries,
  originalWidgetId,
  findWidgetEntry,
  sourceWidgetId,
  resolveEventSettings,
  type WidgetInstance,
} from "../src";
const first: WidgetInstance = { id: randomUUID(), kind: "plaza", title: "散场交流", open: true };
const second: WidgetInstance = { ...first, id: randomUUID(), title: "作品分享" };
const album: WidgetInstance = {
  id: randomUUID(),
  kind: "album",
  source_id: first.id.toUpperCase(),
  title: "第一天",
  open: true,
};

it("同种两份来源只认指定编号，原入口失效不猜另一份", () => {
  const settings = resolveEventSettings({ entrances: { widgets: [first, second, album] } });
  expect(findWidgetEntry(settings, "plaza", second.id)?.open).toBe(true);
  expect(findWidgetEntry(settings, "plaza")).toBeUndefined();
  expect(sourceWidgetId(album)).toBe(first.id);
  expect(findWidgetEntry(settings, "album", album.id)?.open).toBe(true);
  for (const widgets of [
    [second, album],
    [{ ...first, open: false }, second, album],
  ]) {
    const selected = resolveEventSettings({ entrances: { widgets } });
    expect(findWidgetEntry(selected, "album", album.id)?.open).toBe(false);
    expect(findWidgetEntry(selected, "plaza", second.id)?.open).toBe(true);
  }
});
it("原场次仍使用稳定编号，删除最后一份不再自动补原入口", () => {
  const settings = resolveEventSettings({});
  const original = widgetEntries(settings);
  expect(new Set(original.map(widgetId)).size).toBe(original.length);
  const removed = resolveEventSettings({ entrances: { removed: ["plaza"] } });
  expect(findWidgetEntry(removed, "plaza")).toBeUndefined();
  expect(findWidgetEntry(removed, "album")?.open).toBe(false);
  expect(findWidgetEntry(settings, "plaza", originalWidgetId("plaza"))?.open).toBe(true);
});
it("禁止编号冲突、错误的发布授权和自己引用自己", () => {
  for (const widgets of [
    [first, { ...second, id: first.id.toUpperCase() }],
    [{ ...first, id: originalWidgetId("feedback") }],
    [{ ...album, posting: "members" }],
    [{ ...album, source_id: album.id }],
    [{ ...first, source_id: second.id }],
  ])
    expect(EventEntrances.safeParse({ widgets }).success).toBe(false);
  expect(
    EventEntrances.safeParse({ widgets: [{ ...first, posting: "organizer" }, album] }).success,
  ).toBe(true);
});
