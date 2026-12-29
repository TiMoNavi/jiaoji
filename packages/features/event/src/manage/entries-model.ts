import {
  ActivityKind,
  Uuid,
  blockDefinition,
  widgetEntries,
  type EventSettings,
  type MemberHomeSlot,
  type ActivityView,
} from "@jiaoji/schema";

export type EntryActivity = Pick<ActivityView, "id" | "kind" | "title" | "open">;
export type EntryChoice = {
  kind: MemberHomeSlot["kind"];
  id?: string;
  title: string;
  open: boolean;
};

export function entryKey(item: EntryChoice) {
  return item.id ?? item.kind;
}

/** 旧场次可以按种类排，新入口按实例排。配置页面保留尚未开放的实例，方便开场前排好。 */
export function entryChoices(settings: EventSettings, activities: readonly EntryActivity[]) {
  const choices: EntryChoice[] = [];
  for (const { id, kind, title, open } of activities) {
    if (!Uuid.safeParse(id).success || !ActivityKind.safeParse(kind).success) continue;
    if (!blockDefinition(kind).pages.includes("member")) continue;
    choices.push({ id, kind, title, open });
  }
  for (const { id, kind, title, open } of widgetEntries(settings))
    choices.push({ id, kind, title, open });
  const rank = new Map(settings.entrances?.order?.map((key, index) => [key, index]));
  const position = (item: EntryChoice) =>
    rank.get(entryKey(item)) ?? rank.get(item.kind) ?? Infinity;
  return choices.sort(
    (a, b) =>
      position(a) - position(b) || blockDefinition(a.kind).order - blockDefinition(b.kind).order,
  );
}
