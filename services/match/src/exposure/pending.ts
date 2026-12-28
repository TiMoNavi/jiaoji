import type { PendingGroups } from "../exposure";
import { bounded, unavailable, type PendingSource } from "./shared";

interface PendingRow {
  count: number;
  with_message?: number;
  without_message?: number;
}

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function groups({ count, with_message, without_message }: PendingRow): PendingGroups {
  if (!validCount(count)) throw unavailable();
  // 兼容只报总数的旧服务。分组只用来核对合计，不改变上限。
  if (with_message === undefined && without_message === undefined)
    return { withMessage: count, withoutMessage: 0 };
  if (
    !validCount(with_message) ||
    !validCount(without_message) ||
    count !== with_message + without_message
  )
    throw unavailable();
  return { withMessage: with_message, withoutMessage: without_message };
}

async function pending(contact: PendingSource, ids: string[]) {
  const counts = new Map<string, PendingGroups>();
  for (let start = 0; start < ids.length; start += 500) {
    const batch = ids.slice(start, start + 500);
    const outstanding = new Set(batch);
    const { items } = await contact.pendingIntroductions({ user_ids: batch });
    for (const item of items) {
      const id = item.user_id.toLowerCase();
      if (!outstanding.delete(id)) throw unavailable();
      counts.set(id, groups(item));
    }
    // 缺人不是零。未拿齐一整批时不能继续发人物卡。
    if (outstanding.size) throw unavailable();
  }
  return counts;
}

export async function pendingCounts(source: PendingSource | undefined, ids: string[]) {
  if (!source) throw unavailable();
  return bounded(pending(source, ids));
}
