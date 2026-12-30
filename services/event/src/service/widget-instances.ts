import {
  widgetEntries,
  widgetId,
  resolveEventSettings,
  EntranceBaseline,
  type EventSettingsEdit,
} from "@jiaoji/schema";
import { isDeepStrictEqual } from "node:util";
import { AppError } from "@jiaoji/server";
import type { EventRow, Transaction } from "./types";
import type { EventRuntime } from "./runtime";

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

/** 不同入口可能重名。只清这次删除的编号，关掉、改名、移动和换来源都不删数据。 */
export async function retireContents(
  runtime: EventRuntime,
  tx: Transaction,
  before: EventRow,
  after: EventRow,
  keys?: string[],
) {
  const prior = new Set(before.retiredWidgetIds);
  const removed = after.retiredWidgetIds.filter((id) => !prior.has(id));
  if (!removed.length) return;
  if (!keys) throw new AppError("conflict", "请从主办方后台核对入口后再删除");
  const remove = runtime.activities?.removeWidget;
  if (!remove) return;
  for (const id of removed) {
    const objects = await remove(tx, before.id, id);
    for (const key of objects) keys.push(key);
  }
}

/** 提交之前不能删对象，否则数据库回滚时原帖的图片会丢失。 */
export async function discardImages(runtime: EventRuntime, keys: string[]) {
  if (!keys.length || !runtime.objects) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("存储响应超时")), 12000);
  });
  try {
    await Promise.race([runtime.objects.delete(keys), limit]);
  } catch {
    console.warn("入口已移除，存储服务未确认图片清理，请检查对象保留策略");
  } finally {
    clearTimeout(timer);
  }
}

export function checkBaseline(current: EventRow, settings: EventSettingsEdit) {
  if (!settings.baseline) return;
  const existing = EntranceBaseline.parse(resolveEventSettings(current.settings));
  if (!isDeepStrictEqual(existing, EntranceBaseline.parse(settings.baseline)))
    throw new AppError("conflict", "活动入口已由其他人改过，请刷新后核对再保存。");
}
