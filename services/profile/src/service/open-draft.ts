import { ensureSession, loadDraft, save } from "./draft";
import { seedLayout } from "./layout";
import { lensFor, type prefetchLens } from "./lens";
import type { ProfileRuntime } from "./runtime";
import type { DraftTransaction } from "./types";

// 填写页和预览会并行打开。两边都在同一把会话锁下取初始版号，
// 避免填写页拿到 0，随即被预览初始化空版式的写入变成旧版本。
export async function openDraft(
  runtime: ProfileRuntime,
  transaction: DraftTransaction,
  userId: string,
  prefetched: Awaited<ReturnType<typeof prefetchLens>>,
) {
  const session = await ensureSession(transaction, userId, true);
  const { event, lens } = await lensFor(runtime, userId, session, prefetched);
  const draft = await loadDraft(transaction, userId, runtime.selection);
  seedLayout(draft, lens);
  if (draft.layoutChanged) await save(runtime, transaction, userId, draft, session, lens, "system");
  return { draft, session, event, lens };
}
