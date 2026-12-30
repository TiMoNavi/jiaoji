import { api } from "@jiaoji/api-client";
import { type EventEntrances, OwnedEvent } from "@jiaoji/schema";
import { conflictingEntries, entryKey, gridChoices, type EntryActivity } from "./entries-model";

export type EntryEdit = Pick<EventEntrances, "profile" | "people" | "order">;
export const collision = "有两个入口的编号重复，请先检查现场板块和小组件，再重新保存。";

function validate(event: OwnedEvent, activities: readonly EntryActivity[], change: EntryEdit) {
  if (conflictingEntries(event.settings, activities)) throw new Error(collision);
  const keys = change.order?.map((value) => value.toLowerCase());
  if (!keys) return change;
  const allowed = new Set(gridChoices(event.settings, activities).map(entryKey));
  if (
    new Set(keys).size !== keys.length ||
    keys.length !== allowed.size ||
    keys.some((id) => !allowed.has(id))
  )
    throw new Error("活动入口已经变更，请刷新后重新排序。");
  return { ...change, order: keys };
}

export async function saveEntries(
  event: OwnedEvent,
  activities: readonly EntryActivity[],
  change: EntryEdit,
  signal: AbortSignal,
) {
  const patch = validate(event, activities, change);
  const path = "/events/" + event.id;
  const data = await api(path, "PATCH", { settings: { entrances: patch } }, signal);
  const result = OwnedEvent.safeParse(data);
  const saved = result.data?.settings.entrances;
  if (
    !result.success ||
    result.data.id !== event.id ||
    !saved ||
    (patch.order && JSON.stringify(patch.order) !== JSON.stringify(saved.order)) ||
    (patch.profile !== undefined && patch.profile !== saved.profile) ||
    (patch.people !== undefined && patch.people !== saved.people)
  )
    throw new Error("没有收到本场最新的入口设置，请刷新确认后再试。");
  return result.data;
}
