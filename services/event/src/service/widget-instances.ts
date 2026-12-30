import {
  widgetEntries,
  widgetId,
  resolveEventSettings,
  type EventSettingsEdit,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { EventRow } from "./types";

function ids(settings?: EventSettingsEdit) {
  return new Map(widgetEntries(resolveEventSettings(settings)).map((e) => [widgetId(e), e.kind]));
}

/** 只让服务端维护已经删除的编号。撤销入口后，旧链接不会自动指向同名新内容。 */
export function retiredWidgets(
  current: Pick<EventRow, "settings" | "retiredWidgetIds">,
  next?: EventSettingsEdit,
) {
  if (!next?.entrances) return;
  const before = ids(current.settings);
  const after = ids(next);
  const obsolete = new Set(current.retiredWidgetIds);
  for (const [id, kind] of after) {
    if (obsolete.has(id) || (before.has(id) && before.get(id) !== kind))
      throw new AppError("conflict", "这个入口已经失效，请刷新后重新添加");
  }
  for (const id of before.keys()) if (!after.has(id)) obsolete.add(id);
  return [...obsolete];
}
