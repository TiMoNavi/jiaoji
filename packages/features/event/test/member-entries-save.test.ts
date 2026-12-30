import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { api } from "@jiaoji/api-client";
import {
  findWidgetEntry,
  EntranceBaseline,
  originalWidgetId,
  widgetIds,
  widgetEntries,
  widgetsOfKind,
  EMPTY_EVENT_INFO,
  OwnedEvent,
  resolveEventSettings,
} from "@jiaoji/schema";
import {
  changeWidget,
  editableWidget,
  newWidget,
  startWidgetEdit,
} from "../src/manage/entries-widget-model";
import { saveEntries, reorder } from "../src/manage/entries-save";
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
    { settings: { entrances: { order }, baseline: event.settings } },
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
    { settings: { entrances: { [key]: false }, baseline: event.settings } },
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

it.each(widgetIds)("添加、改名、关闭和删除 %s 后保留原入口及原编号，删完不补回", (kind) => {
  const { event, activities } = venue();
  const settings = event.settings;
  const original = originalWidgetId(kind);
  const second = newWidget(settings, kind, randomUUID());
  if (kind === "album") second.source_id = originalWidgetId("plaza");
  settings.entrances!.order = [kind, ...activities.map((item) => item.id)];
  const apply = (item: typeof second, deleting = false) => {
    const patch = changeWidget(settings, activities, item, deleting);
    settings.entrances = { ...settings.entrances, ...patch };
  };
  apply(second);
  expect(settings.entrances!.order![0]).toBe(original);
  expect(findWidgetEntry(settings, kind)).toMatchObject({ id: original, open: true });
  expect(findWidgetEntry(settings, kind, second.id)?.open).toBe(false);
  apply({ ...second, title: "周末同行", open: true });
  expect(findWidgetEntry(settings, kind, second.id)).toMatchObject({
    title: "周末同行",
    open: true,
  });
  const first = editableWidget(settings, findWidgetEntry(settings, kind)!);
  apply({ ...first, open: false });
  expect(findWidgetEntry(settings, kind)?.open).toBe(false);
  expect(findWidgetEntry(settings, kind, second.id)?.open).toBe(true);
  apply(first, true);
  expect(findWidgetEntry(settings, kind)).toBeUndefined();
  expect(settings.entrances?.order).not.toContain(first.id);
  apply(second, true);
  expect(settings.entrances?.removed).toEqual([kind]);
  expect(widgetsOfKind(widgetEntries(settings), kind)).toEqual([]);
  const third = newWidget(settings, kind, randomUUID());
  apply(third);
  expect(findWidgetEntry(settings, kind)).toBeUndefined();
  expect(settings.entrances?.removed).toEqual([]);
  expect(findWidgetEntry(settings, kind, third.id)?.open).toBe(false);
});

it("关闭总开关时改名不覆盖单独开关，删除来源后另一个同名广场不能接替", () => {
  const { event, activities } = venue();
  const settings = event.settings;
  settings.plaza.enabled = false;
  const base = editableWidget(settings, findWidgetEntry(settings, "plaza")!);
  expect(base.open).toBe(true);
  const more = { ...base, id: randomUUID(), posting: "organizer" as const };
  settings.entrances = changeWidget(settings, activities, more);
  settings.plaza.enabled = true;
  expect(findWidgetEntry(settings, "plaza")?.open).toBe(true);
  expect(findWidgetEntry(settings, "plaza", more.id)?.posting).toBe("organizer");
  expect(findWidgetEntry(settings, "album")?.open).toBe(true);
  settings.entrances = changeWidget(settings, activities, base, true);
  expect(findWidgetEntry(settings, "album")?.open).toBe(false);
  const album = editableWidget(settings, findWidgetEntry(settings, "album")!);
  expect(album.source_id).toBe(base.id);
  settings.entrances = changeWidget(settings, activities, { ...album, source_id: more.id });
  expect(findWidgetEntry(settings, "album")?.open).toBe(true);
});

it("新增入口只信任完整回执，标题、开放状态或编号变动都不算保存成功", async () => {
  const { event, activities, request, signal } = venue();
  const widget = newWidget(event.settings, "feedback", randomUUID());
  const change = changeWidget(event.settings, activities, widget);
  const updated = structuredClone(event);
  updated.settings.entrances = change;
  const save = () => saveEntries(event, activities, change, signal);
  request.mockResolvedValueOnce(updated);
  expect(await save()).toMatchObject({ id: event.id });
  for (const field of [{ id: randomUUID() }, { open: true }, { title: "别的名字" }]) {
    const wrong = structuredClone(updated);
    Object.assign(wrong.settings.entrances!.widgets!.at(-1)!, field);
    request.mockResolvedValueOnce(wrong);
    await expect(save()).rejects.toThrow("刷新确认");
  }
});

function channels() {
  const room = venue();
  const settings = room.event.settings;
  const first = {
    kind: "plaza" as const,
    id: originalWidgetId("plaza"),
    title: "讨论区",
    open: true,
  };
  const second = { ...first, id: randomUUID() };
  settings.poster_id = randomUUID();
  settings.entrances = { ...settings.entrances, widgets: [first, second] };
  const draft = startWidgetEdit(settings, second);
  return { ...room, settings, first, second, draft };
}

it("编辑时固定原名称、序号和配置，确认删除不能使用未保存的标题", () => {
  const { settings, second, draft, activities, first } = channels();
  draft.value.title = "未保存的新名称";
  settings.entrances!.widgets!.reverse();
  second.title = "对方刚改的名称";
  expect(draft.original).toStrictEqual({ number: 2, title: "讨论区" });
  expect(draft.baseline.entrances?.widgets?.[1]).toStrictEqual({ ...second, title: "讨论区" });
  expect(draft.baseline).not.toHaveProperty("poster_id");
  expect(changeWidget(draft.baseline, activities, draft.value, true).widgets).toEqual([first]);
});

it.each(["改名", "开关", "删除", "发帖权限", "新增"] as const)(
  "编辑期间他人关闭或新增入口，不能用旧表%s",
  async (action) => {
    const { event, settings, second, first, draft, activities, request, signal } = channels();
    const adding = startWidgetEdit(settings, newWidget(settings, "plaza", randomUUID()));
    const edit = action === "新增" ? adding : draft;
    const value = { ...edit.value };
    if (action === "改名") value.title = "新名称";
    if (action === "开关") value.open = false;
    if (action === "发帖权限") value.posting = "organizer";
    const patch = changeWidget(edit.baseline, activities, value, action === "删除");
    const save = () => saveEntries(event, activities, patch, signal, edit.baseline);
    first.open = false;
    await expect(save()).rejects.toThrow("刷新后核对");
    first.open = true;
    const extra = { ...second, id: randomUUID(), title: "乙新增的入口" };
    settings.entrances!.widgets!.push(extra);
    expect(edit.baseline.entrances?.widgets).toHaveLength(2);
    await expect(save()).rejects.toThrow("刷新后核对");
    expect(request).not.toHaveBeenCalled();
  },
);

it("连续调整入口顺序始终使用第一次移动前的设置，拒绝覆盖别人修改的总开关", async () => {
  const { event, settings, activities, request, signal } = channels();
  const before = EntranceBaseline.parse(settings);
  const rows = gridChoices(settings, activities);
  const first = reorder(settings, moveEntry(rows, 0, 1));
  settings.plaza.enabled = false;
  const current = gridChoices(first.baseline, activities, first.order);
  const next = reorder(settings, moveEntry(current, 1, 2), first);
  expect(next.baseline).toStrictEqual(before);
  expect(next.order).not.toEqual(first.order);
  await expect(
    saveEntries(event, activities, { order: next.order }, signal, next.baseline),
  ).rejects.toThrow("刷新后核对");
  expect(request).not.toHaveBeenCalled();
});

it("只更新海报不影响编辑，服务端锁内发现过时则保留冲突提示且不自动再发", async () => {
  const { event, settings, draft, activities, request, signal } = channels();
  settings.poster_id = randomUUID();
  const change = changeWidget(draft.baseline, activities, { ...draft.value, posting: "organizer" });
  const baseline = structuredClone(draft.baseline);
  const message = "活动入口已由其他人改过，请刷新后核对再保存。";
  request.mockRejectedValueOnce(new Error(message));
  await expect(saveEntries(event, activities, change, signal, draft.baseline)).rejects.toThrow(
    message,
  );
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "/events/" + event.id,
    "PATCH",
    { settings: { entrances: change, baseline } },
    signal,
  );
  expect(baseline).not.toHaveProperty("poster_id");
});

it("相册正在改来源时，不能覆盖刚被删除的来源", async () => {
  const { settings, first, second, request, event, activities, signal } = channels();
  const value = editableWidget(settings, findWidgetEntry(settings, "album")!);
  const draft = startWidgetEdit(settings, value);
  draft.value.source_id = second.id;
  const patch = changeWidget(draft.baseline, activities, draft.value);
  settings.entrances!.widgets = [first];
  await expect(saveEntries(event, activities, patch, signal, draft.baseline)).rejects.toThrow(
    "刷新后核对",
  );
  expect(request).not.toHaveBeenCalled();
});
