import {
  blockDefinition,
  EntranceBaseline,
  originalWidgetId,
  sourceWidgetId,
  widgetEntries,
  widgetId,
  widgetsOfKind,
  type WidgetEntry,
  type WidgetKind,
  type WidgetInstance,
  type EventSettings,
  type EventEntrances,
} from "@jiaoji/schema";
import { entryKey, gridChoices, type EntryActivity } from "./entries-model";

/** 名称、序号和整份配置都以点击设置时所见为准。 */
export function startWidgetEdit(settings: EventSettings, value: WidgetInstance) {
  const baseline = EntranceBaseline.parse(settings);
  const entries = widgetEntries(baseline);
  const index = entries.findIndex((entry) => widgetId(entry) === widgetId(value));
  const existing = entries[index];
  const original = existing ? { number: index + 1, title: existing.title } : undefined;
  return { baseline, original, value: { ...value } };
}

export type WidgetDraft = ReturnType<typeof startWidgetEdit>;

export function editableWidget(settings: EventSettings, entry: WidgetEntry): WidgetInstance {
  const configured = settings.entrances?.widgets?.find(
    (item) => widgetId(item) === widgetId(entry),
  );
  // 保留主开关或来源暂时关闭时各自的开放意愿。
  return {
    id: widgetId(entry),
    kind: entry.kind,
    title: entry.title,
    open: configured?.open ?? !settings.entrances?.hidden?.includes(entry.kind),
    source_id: sourceWidgetId(entry),
    posting: configured?.posting,
  };
}

export function newWidget(settings: EventSettings, kind: WidgetKind, id: string): WidgetInstance {
  const count = widgetsOfKind(widgetEntries(settings), kind).length;
  const title = blockDefinition(kind).title + (count ? " " + (count + 1) : "");
  return { kind, id, title, open: false };
}

export function availableSources(settings: EventSettings, kind: WidgetKind) {
  const source = blockDefinition(kind).integration?.dependsOn;
  return source ? widgetsOfKind(widgetEntries(settings), source) : undefined;
}

function changedWidgets(settings: EventSettings, input: WidgetInstance, deleting: boolean) {
  const { kind } = input;
  const entries = settings.entrances?.widgets ?? [];
  const other = entries.filter((item) => item.kind !== kind);
  // 第一次添加同类入口时，显式保留旧场原件和编号，使旧记录仍然可达。
  const peers = widgetsOfKind(widgetEntries(settings), kind);
  const retained = peers.filter((item) => widgetId(item) !== widgetId(input));
  const remaining = retained.map(
    (item) =>
      entries.find((row) => widgetId(row) === widgetId(item)) ?? editableWidget(settings, item),
  );
  if (!deleting) {
    const index = peers.findIndex((item) => widgetId(item) === widgetId(input));
    remaining.splice(index < 0 ? remaining.length : index, 0, input);
  }
  const removed = (settings.entrances?.removed ?? []).filter((id) => id !== kind);
  if (!remaining.length) removed.push(kind);
  const hidden = (settings.entrances?.hidden ?? []).filter((id) => id !== kind);
  return { widgets: [...other, ...remaining], hidden, removed };
}

export function changeWidget(
  settings: EventSettings,
  activities: readonly EntryActivity[],
  input: WidgetInstance,
  deleting = false,
): EventEntrances {
  const changed = changedWidgets(settings, input, deleting);
  const earlier = settings.entrances?.order;
  if (!earlier?.length) return changed;
  const order = earlier.map((key) => (key === input.kind ? originalWidgetId(input.kind) : key));
  const next = { ...settings, entrances: { ...settings.entrances, ...changed, order } };
  return { ...changed, order: gridChoices(next, activities).map(entryKey) };
}
