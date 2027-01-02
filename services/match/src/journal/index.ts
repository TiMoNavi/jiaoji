/** 仅在 match 内部使用。调用处须先核验本人、入场、发布和授权，读取旧记录后再复验快照。 */
import type { Db } from "@jiaoji/db";
import { eq, or } from "drizzle-orm";
import { modelCalls, recommendationLog as picks } from "../db";
import { excluded, react, reactDialogue, read, recent, save, session } from "./records";
import type { DialogueReaction, JournalEntry, JournalReaction, UsageEntry } from "./types";
import { recordUsage, usage } from "./usage";
import { idOf, protectJournal } from "./validate";

export type {
  JournalEntry,
  JournalReaction,
  JournalRecord,
  JournalSurface,
  UsageEntry,
  UsageTotals,
} from "./types";
export { directionKey } from "./validate";

export function createJournal(db: Db, clock: () => Date = () => new Date()) {
  return {
    save: (entries: readonly JournalEntry[]) => protectJournal(() => save(db, entries, clock)),
    read: (viewerId: string, eventId: string, id: string) =>
      protectJournal(() => read(db, viewerId, eventId, id)),
    recent: (viewerId: string, eventId: string, admissionId: string) =>
      protectJournal(() => recent(db, viewerId, eventId, admissionId)),
    session: (viewerId: string, eventId: string, sessionId: string) =>
      protectJournal(() => session(db, viewerId, eventId, sessionId)),
    excluded: (viewerId: string, eventId: string, directionKey: string) =>
      protectJournal(() => excluded(db, viewerId, eventId, directionKey)),
    react: (viewerId: string, eventId: string, id: string, reaction: JournalReaction) =>
      protectJournal(() => react(db, viewerId, eventId, id, reaction)),
    reactDialogue: (input: DialogueReaction) => protectJournal(() => reactDialogue(db, input)),
    recordUsage: (input: UsageEntry) => protectJournal(() => recordUsage(db, input, clock)),
    usage: (userId: string, eventId?: string) => protectJournal(() => usage(db, userId, eventId)),
  };
}
export type Journal = ReturnType<typeof createJournal>;

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** 注销时由调用方在已确认注销的事务中执行。作为候选出现的旧记录也不能保留。 */
export async function eraseUserJournal(tx: Transaction, userId: string) {
  const id = idOf(userId);
  await tx.delete(picks).where(or(eq(picks.viewerId, id), eq(picks.targetId, id)));
  await tx.delete(modelCalls).where(eq(modelCalls.userId, id));
}

export async function eraseEventJournal(tx: Transaction, eventId: string) {
  const id = idOf(eventId);
  await tx.delete(picks).where(eq(picks.eventId, id));
  await tx.delete(modelCalls).where(eq(modelCalls.eventId, id));
}
