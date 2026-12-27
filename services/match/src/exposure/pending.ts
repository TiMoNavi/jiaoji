import { bounded, unavailable, type PendingSource } from "./shared";

async function pending(contact: PendingSource, ids: string[]) {
  const counts = new Map<string, number>();
  for (let start = 0; start < ids.length; start += 500) {
    const batch = ids.slice(start, start + 500);
    const outstanding = new Set(batch);
    const { items } = await contact.pendingIntroductions({ user_ids: batch });
    for (const { user_id, count } of items) {
      const id = user_id.toLowerCase();
      if (!outstanding.delete(id) || !Number.isSafeInteger(count) || count < 0) throw unavailable();
      counts.set(id, count);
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
