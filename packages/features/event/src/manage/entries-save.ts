import { api } from "@jiaoji/api-client";
import { EntranceBaseline, EventEntrances, OwnedEvent } from "@jiaoji/schema";
import { conflictingEntries, entryKey, gridChoices, type EntryActivity } from "./entries-model";

export type EntryEdit = EventEntrances;
export type OrderDraft = { baseline: EntranceBaseline; order: string[] };

export function reorder(
  settings: OwnedEvent["settings"],
  order: string[],
  draft?: OrderDraft,
): OrderDraft {
  return { order, baseline: draft?.baseline ?? EntranceBaseline.parse(settings) };
}

export const collision = "有两个入口的编号重复，请先检查现场板块和小组件，再重新保存。";

function validate(event: OwnedEvent, activities: readonly EntryActivity[], change: EntryEdit) {
  const settings = change.widgets
    ? {
        ...event.settings,
        entrances: {
          ...event.settings.entrances,
          ...change,
          order: event.settings.entrances?.order,
        },
      }
    : event.settings;
  if (conflictingEntries(settings, activities)) throw new Error(collision);
  if (change.widgets && change.widgets.length > 20)
    throw new Error("最多可设置 20 个小组件。请先删除不再用的入口。");
  if (!EventEntrances.safeParse(change).success)
    throw new Error("活动入口已经变更，请刷新后重新排序。");
  const keys = change.order?.map((value) => value.toLowerCase());
  if (!keys) return EventEntrances.parse(change);
  const allowed = new Set(gridChoices(settings, activities).map(entryKey));
  if (
    new Set(keys).size !== keys.length ||
    keys.length !== allowed.size ||
    keys.some((id) => !allowed.has(id))
  )
    throw new Error("活动入口已经变更，请刷新后重新排序。");
  return EventEntrances.parse({ ...change, order: keys });
}

export async function saveEntries(
  event: OwnedEvent,
  activities: readonly EntryActivity[],
  change: EntryEdit,
  signal: AbortSignal,
  baseline = EntranceBaseline.parse(event.settings),
) {
  if (JSON.stringify(EntranceBaseline.parse(event.settings)) !== JSON.stringify(baseline))
    throw new Error("活动入口已经变更，请刷新后核对再保存。");
  const patch = validate(event, activities, change);
  const path = "/events/" + event.id;
  const data = await api(path, "PATCH", { settings: { entrances: patch, baseline } }, signal);
  const result = OwnedEvent.safeParse(data);
  const saved = result.data?.settings.entrances;
  if (
    !result.success ||
    result.data.id !== event.id ||
    !saved ||
    (["order", "widgets", "hidden", "removed"] as const).some(
      (key) =>
        patch[key] !== undefined && JSON.stringify(patch[key]) !== JSON.stringify(saved[key]),
    ) ||
    (patch.profile !== undefined && patch.profile !== saved.profile) ||
    (patch.people !== undefined && patch.people !== saved.people)
  )
    throw new Error("没有收到本场最新的入口设置，请刷新确认后再试。");
  return result.data;
}
