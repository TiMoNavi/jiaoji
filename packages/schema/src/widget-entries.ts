import { blockDefinition, widgetIds, type WidgetKind } from "./extensions";
import type { EventSettings } from "./event";

export interface WidgetEntry {
  kind: WidgetKind;
  id?: string;
  source_id?: string;
  posting?: "members" | "organizer";
  title: string;
  open: boolean;
  initial: "always" | "linked" | "guide";
}

function permitted(settings: EventSettings, kind: WidgetKind) {
  const field: unknown = Object.hasOwn(settings, kind) ? Reflect.get(settings, kind) : undefined;
  return !(field && typeof field === "object" && "enabled" in field && field.enabled === false);
}

function entriesFor(kind: WidgetKind, settings: EventSettings): WidgetEntry[] {
  const block = blockDefinition(kind);
  const settingsForKind = settings.entrances?.widgets?.filter((item) => item.kind === kind) ?? [];
  const initial = block.integration?.initial ?? "guide";
  const enabled = permitted(settings, kind);
  if (settingsForKind.length)
    return settingsForKind.map((row) => ({ ...row, open: row.open && enabled, initial }));
  if (settings.entrances?.removed?.includes(kind)) return [];
  return [
    {
      kind,
      title: block.title,
      initial,
      open: enabled && !settings.entrances?.hidden?.includes(kind),
    },
  ];
}

/** 老场未指定实例时仅指向各自原入口。删掉的原入口不能改指同类新入口。 */
export function originalWidgetId(kind: WidgetKind) {
  const id = blockDefinition(kind).integration?.legacyId;
  if (!id) throw new Error("找不到原入口编号");
  return id;
}
export function widgetId(entry: Pick<WidgetEntry, "kind" | "id">) {
  return (entry.id ?? originalWidgetId(entry.kind)).toLowerCase();
}
export function sourceWidgetId(entry: Pick<WidgetEntry, "kind" | "source_id">) {
  const source = blockDefinition(entry.kind).integration?.dependsOn;
  return source ? (entry.source_id?.toLowerCase() ?? originalWidgetId(source)) : undefined;
}
export function findWidgetEntry(settings: EventSettings, kind: WidgetKind, id?: string) {
  return widgetByInstance(widgetEntries(settings), kind, id);
}

export function widgetsOfKind(entries: readonly WidgetEntry[], kind: WidgetKind) {
  return entries.filter((entry) => entry.kind === kind);
}

export function widgetByInstance(entries: readonly WidgetEntry[], kind: WidgetKind, id?: string) {
  const target = id === undefined ? originalWidgetId(kind) : id.toLowerCase();
  const found = widgetsOfKind(entries, kind).filter((row) => widgetId(row) === target);
  return found.length === 1 ? found[0] : undefined;
}

/** 主办方读全部配置。参加者必须另按 open 裁剪，并在点击时复核。 */
export function widgetEntries(settings: EventSettings): WidgetEntry[] {
  const all = widgetIds.flatMap((kind) => entriesFor(kind, settings));
  const byKind = new Map(widgetIds.map((kind) => [kind, all.filter((item) => item.kind === kind)]));
  function canOpen(item: WidgetEntry, path: Set<WidgetKind>): boolean {
    if (!item.open || path.has(item.kind)) return false;
    const source = blockDefinition(item.kind).integration?.dependsOn;
    if (!source) return true;
    const seen = new Set(path).add(item.kind);
    return (
      byKind
        .get(source)
        ?.some((row) => widgetId(row) === sourceWidgetId(item) && canOpen(row, seen)) ?? false
    );
  }
  return all.map((item) => ({ ...item, open: canOpen(item, new Set()) }));
}

/** 旧接口中仍有帖子和相册两个单项入口。由各自的说明唯一指定来源。 */
export function originalSource(feature: "posting" | "photos") {
  const kind = widgetIds.find((id) => blockDefinition(id).integration?.[feature]);
  if (!kind) throw new Error("原有入口未声明来源");
  return kind;
}
