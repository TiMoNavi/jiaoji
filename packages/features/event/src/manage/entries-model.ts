import {
  ActivityKind,
  Uuid,
  blockDefinition,
  widgetEntries,
  type EventSettings,
  type MemberHomeSlot,
  type ActivityPresetStatus,
} from "@jiaoji/schema";

export type EntryActivity = Pick<
  ActivityPresetStatus["activities"][number],
  "id" | "kind" | "title" | "open" | "configured"
>;
type Issues = ActivityPresetStatus["issues"];
export const entryVisibilityHint =
  "只统计已开启且设置好的入口。每个人看到的入口还取决于时间、会场和身份。";
export type EntryChoice = {
  kind: MemberHomeSlot["kind"];
  id?: string;
  title: string;
  open: boolean;
  preparation?: "incomplete" | "unknown";
};

/** 旧摘要没有配置标记，才沿用准备提示。已配好的板块也可能有建议。 */
export function entryConfigured(item: Pick<EntryActivity, "id" | "configured">, issues?: Issues) {
  return item.configured ?? !issues?.some((issue) => issue.activity_id === item.id);
}

export function entryKey(item: EntryChoice) {
  return item.id?.toLowerCase() ?? item.kind;
}

/** 旧场次可以按种类排，新入口按实例排。配置页面保留尚未开放的实例，方便开场前排好。 */
export function entryChoices(
  settings: EventSettings,
  activities: readonly EntryActivity[],
  issues?: Issues,
) {
  const choices: EntryChoice[] = [];
  for (const item of activities) {
    const { id, kind, title, open } = item;
    if (!Uuid.safeParse(id).success || !ActivityKind.safeParse(kind).success) continue;
    if (!blockDefinition(kind).pages.includes("member")) continue;
    const available = open && entryConfigured(item, issues);
    const choice: EntryChoice = { id, kind, title, open: available };
    if (open && !available)
      choice.preparation = item.configured === false ? "incomplete" : "unknown";
    choices.push(choice);
  }
  for (const { id, kind, title, open } of widgetEntries(settings))
    choices.push({ id, kind, title, open });
  const rank = new Map(settings.entrances?.order?.map((key, index) => [key.toLowerCase(), index]));
  const position = (item: EntryChoice) =>
    rank.get(entryKey(item)) ?? rank.get(item.kind) ?? Infinity;
  return choices.sort(
    (a, b) =>
      position(a) - position(b) || blockDefinition(a.kind).order - blockDefinition(b.kind).order,
  );
}

export function conflictingEntries(settings: EventSettings, activities: readonly EntryActivity[]) {
  const widgets = settings.entrances?.widgets ?? [];
  const ids = [...widgets, ...activities].map((row) => row.id.toLowerCase());
  return new Set(ids).size !== ids.length;
}

export function gridChoices(
  settings: EventSettings,
  activities: readonly EntryActivity[],
  draft?: string[],
  issues?: Issues,
) {
  const order = draft ?? settings.entrances?.order;
  const selected = { ...settings, entrances: { ...settings.entrances, order } };
  return entryChoices(selected, activities, issues).filter(
    (item) =>
      item.id ||
      blockDefinition(item.kind).integration?.initial === "always" ||
      order?.includes(item.kind),
  );
}

export function moveEntry(items: readonly EntryChoice[], from: number, to: number) {
  const order = items.map(entryKey);
  if (from < 0 || to < 0 || from >= items.length || to >= items.length) return order;
  order.splice(to, 0, ...order.splice(from, 1));
  return order;
}
