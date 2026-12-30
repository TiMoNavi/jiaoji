import { activeMaterialIds } from "./materials";
import { availableSource, builderDraft } from "./interview-policy";
import { confirmSelection } from "./event";
import type { ProfileRuntime } from "./runtime";
import { builderSessions } from "../db";
import type { Card, DraftTransaction } from "./types";
import { ensureSession, loadDraft } from "./draft";
import { eq } from "drizzle-orm";
import { pushCard } from "./cards";
import { metaOf } from "../model";

async function withSession<T>(
  runtime: ProfileRuntime,
  userId: string,
  fn: (
    session: typeof builderSessions.$inferSelect,
    transaction: DraftTransaction,
  ) => Promise<T> | T,
) {
  const { db, clock } = runtime;

  await confirmSelection(runtime);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const out = await fn(session, transaction);
    await transaction
      .update(builderSessions)
      .set({
        stage: session.stage,
        cards: session.cards,
        contactOpened: session.contactOpened,
        eventId: session.eventId,
        updatedAt: clock(),
      })
      .where(eq(builderSessions.userId, userId));
    return out;
  });
}

export async function addCard(
  runtime: ProfileRuntime,
  userId: string,
  type: Card["type"],
  body: Record<string, unknown>,
) {
  return withSession(runtime, userId, (session) => pushCard(runtime, session, type, body));
}

/** 事实在草稿里，才能放进确认卡和预览卡 */
export async function factsDigest(runtime: ProfileRuntime, userId: string, ids: string[]) {
  const { db } = runtime;

  const loaded = await loadDraft(db, userId, runtime.selection);
  const selected = await activeMaterialIds(runtime, userId);
  await confirmSelection(runtime);
  const draft = builderDraft(loaded, selected);
  const missing = ids.filter((id) => !draft.rows.has(id));
  if (missing.length)
    throw new Error(
      `找不到这些草稿：${missing.join("、")}。先用 profile.get_context 看一下现有的 id。`,
    );
  return ids.map((id) => {
    const row = draft.rows.get(id)!;
    return {
      fact: id,
      block: row.blockType,
      text: row.text,
      quote: availableSource(row, selected) ? metaOf(row).quote : undefined,
      revision: row.rev,
    };
  });
}

export async function markContactOpened(runtime: ProfileRuntime, userId: string) {
  await withSession(runtime, userId, (session) => {
    session.contactOpened = true;
  });
}

/** 把活动绑到这位用户的访谈上（决定镜头） */
export async function bindEvent(runtime: ProfileRuntime, userId: string, eventId: string | null) {
  await withSession(runtime, userId, (session) => {
    session.eventId = eventId;
  });
}
