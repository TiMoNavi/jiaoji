import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { api } from "@jiaoji/api-client";
import { EMPTY_EVENT_INFO, OwnedEvent, resolveEventSettings } from "@jiaoji/schema";
import { saveEntries } from "../src/manage/entries-save";
import { gridChoices, entryKey, moveEntry, type EntryActivity } from "../src/manage/entries-model";

vi.mock("@jiaoji/api-client", () => ({ api: vi.fn() }));

function venue() {
  const event = OwnedEvent.parse({
    id: randomUUID(),
    status: "published",
    code: null,
    kind: "casual",
    audience: "",
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    announcement: "",
    settings: resolveEventSettings({ entrances: { people: true, profile: true } }),
    info: { ...EMPTY_EVENT_INFO, title: "工坊日" },
    member_count: 8,
    pending_count: 0,
    is_owner: true,
  });
  const activities: EntryActivity[] = ["南厅", "北厅"].map((title, index) => ({
    id: randomUUID(),
    kind: "schedule",
    title,
    open: !index,
  }));
  const request = vi.mocked(api).mockReset();
  const signal = new AbortController().signal;
  return { event, activities, request, signal };
}

it("箭头排序只提交入口顺序，等服务端确认同一场保存结果", async () => {
  const { event, activities, request, signal } = venue();
  const items = gridChoices(event.settings, activities);
  const order = moveEntry(items, 0, 1);
  expect(items.map(entryKey)).toEqual([activities[0]!.id, activities[1]!.id, "plaza"]);
  expect(order).toEqual([activities[1]!.id, activities[0]!.id, "plaza"]);
  expect(moveEntry(items, 0, -1)).toEqual(items.map(entryKey));
  const updated = structuredClone(event);
  updated.settings.entrances!.order = order;
  request.mockResolvedValueOnce(updated);
  expect(await saveEntries(event, activities, { order }, signal)).toEqual(updated);
  expect(request).toHaveBeenCalledWith(
    "/events/" + event.id,
    "PATCH",
    { settings: { entrances: { order } } },
    signal,
  );
  expect(gridChoices(updated.settings, activities).map(entryKey)).toEqual(order);
});

it.each(["people", "profile"] as const)("只修改 %s，不把旧板块设置一起写回", async (key) => {
  const { event, activities, request, signal } = venue();
  const updated = structuredClone(event);
  updated.settings.entrances![key] = false;
  request.mockResolvedValueOnce(updated);
  await saveEntries(event, activities, { [key]: false }, signal);
  expect(request).toHaveBeenCalledWith(
    "/events/" + event.id,
    "PATCH",
    { settings: { entrances: { [key]: false } } },
    signal,
  );
});

it("同一编号、缺项或未知实例不得保存，即使大小写不同", async () => {
  const { event, activities, request, signal } = venue();
  const id = activities[1]!.id;
  for (const order of [[id, id.toUpperCase(), "plaza"], [id], [id, randomUUID(), "plaza"]])
    await expect(saveEntries(event, activities, { order }, signal)).rejects.toThrow(
      "活动入口已经变更",
    );
  event.settings.entrances!.widgets = [
    { id: id.toUpperCase(), kind: "icebreaker", title: "进场", open: true },
  ];
  await expect(saveEntries(event, activities, { people: false }, signal)).rejects.toThrow(
    "编号重复",
  );
  expect(request).not.toHaveBeenCalled();
});

it("失败、错场和没有应用回执时不能报保存成功", async () => {
  const { event, activities, request, signal } = venue();
  const change = () => saveEntries(event, activities, { profile: false }, signal);
  request
    .mockRejectedValueOnce(new Error("暂时无法保存"))
    .mockResolvedValueOnce(event)
    .mockResolvedValueOnce({ ...event, id: randomUUID() });
  await expect(change()).rejects.toThrow("暂时无法保存");
  await expect(change()).rejects.toThrow("刷新确认");
  await expect(change()).rejects.toThrow("刷新确认");
});
