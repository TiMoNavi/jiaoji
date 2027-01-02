import { isDeepStrictEqual } from "node:util";
import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { recommendationLog as picks } from "../db";
import type { DialogueReaction, JournalEntry, JournalReaction, JournalRecord } from "./types";
import { batch, checked, conflict, idOf, keyOf, reaction } from "./validate";

type Row = typeof picks.$inferSelect;

// 内部顺序用于同毫秒的多批记录排序，不把全局计数返回给调用方。
function record({ displayOrder: _, ...result }: Row): JournalRecord {
  return result;
}

function sameEntry(saved: Row | undefined, input: Required<JournalEntry>) {
  if (!saved) throw conflict();
  const { createdAt: _, reaction: current, ...stored } = record(saved);
  if (!isDeepStrictEqual(input, stored)) throw conflict();
  return { ...stored, createdAt: saved.createdAt, reaction: current };
}

function scope(viewerId: string, eventId: string) {
  return and(eq(picks.viewerId, idOf(viewerId)), eq(picks.eventId, idOf(eventId)));
}

/** 只接收确实选中展示的卡。整批在同一事务内写入，重放编号不改变展示次序和反应。 */
export async function save(
  db: Db,
  input: readonly JournalEntry[],
  clock: () => Date,
): Promise<JournalRecord[]> {
  const entries = batch(input);
  const first = entries[0];
  if (!first) return [];
  const createdAt = clock();
  return db.transaction(async (tx) => {
    await tx
      .insert(picks)
      .values(entries.map((entry) => ({ ...entry, createdAt })))
      .onConflictDoNothing();
    const ids = entries.map((row) => row.recommendationId);
    const rows = await tx
      .select()
      .from(picks)
      .where(and(scope(first.viewerId, first.eventId), inArray(picks.recommendationId, ids)));
    const saved = new Map(rows.map((row) => [row.recommendationId, row]));
    return entries.map((entry) => sameEntry(saved.get(entry.recommendationId), entry));
  });
}

export async function read(db: Db, viewerId: string, eventId: string, id: string) {
  const [row] = await db
    .select()
    .from(picks)
    .where(and(scope(viewerId, eventId), eq(picks.recommendationId, idOf(id))));
  return row ? record(row) : null;
}

export async function session(db: Db, viewerId: string, eventId: string, sessionId: string) {
  const rows = await db
    .select()
    .from(picks)
    .where(and(scope(viewerId, eventId), eq(picks.sessionId, idOf(sessionId))))
    .orderBy(asc(picks.displayOrder));
  return rows.map(record);
}

/** 每位候选只回本次入场后的最近一次。不要让一个人的多次介绍占满回顾。 */
export async function recent(db: Db, viewerId: string, eventId: string, admissionId: string) {
  const latest = await db
    .selectDistinctOn([picks.targetId])
    .from(picks)
    .where(and(scope(viewerId, eventId), eq(picks.viewerAdmissionId, idOf(admissionId))))
    .orderBy(picks.targetId, desc(picks.displayOrder));
  return latest.sort((a, b) => Number(b.displayOrder) - Number(a.displayOrder)).map(record);
}

export async function excluded(db: Db, viewerId: string, eventId: string, direction: string) {
  const skipped = and(eq(picks.reaction, "skip"), eq(picks.directionKey, keyOf(direction)));
  const rows = await db
    .selectDistinct({ id: picks.targetId })
    .from(picks)
    .where(and(scope(viewerId, eventId), or(eq(picks.reaction, "known"), skipped)));
  return new Set(rows.map((row) => row.id));
}

function reactionChange(choice: JournalReaction) {
  const next = checked(reaction, choice);
  // 已认识跨轮次生效，旧页面上的“跳过”不能覆盖它。“想认识”不代发介绍。
  return { reaction: sql`case when ${picks.reaction}='known' then 'known' else ${next} end` };
}

export async function react(
  db: Db,
  viewerId: string,
  eventId: string,
  id: string,
  choice: JournalReaction,
) {
  const [row] = await db
    .update(picks)
    .set(reactionChange(choice))
    .where(and(scope(viewerId, eventId), eq(picks.recommendationId, idOf(id))))
    .returning();
  return row ? record(row) : null;
}

/** 旧轮次也必须逐张命中原对话和方向。任何一张失效，整批回滚。 */
export async function reactDialogue(db: Db, input: DialogueReaction) {
  if (!input.targets.length) return;
  const targets = input.targets.map((item) =>
    and(
      eq(picks.recommendationId, idOf(item.recommendationId)),
      eq(picks.targetId, idOf(item.targetId)),
      eq(picks.targetAdmissionId, idOf(item.targetAdmissionId)),
    ),
  );
  const condition = and(
    scope(input.viewerId, input.eventId),
    eq(picks.viewerAdmissionId, idOf(input.viewerAdmissionId)),
    eq(picks.surface, "dialogue"),
    eq(picks.sessionId, idOf(input.sessionId)),
    eq(picks.directionKey, keyOf(input.directionKey)),
    or(...targets),
  );
  await db.transaction(async (tx) => {
    const changed = await tx
      .update(picks)
      .set(reactionChange(input.reaction))
      .where(condition)
      .returning({ id: picks.recommendationId });
    if (changed.length !== targets.length)
      throw new AppError("conflict", "本次推荐已失效，请回到活动重新找人");
  });
}
