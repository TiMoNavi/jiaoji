import { notifyPermissionChanges } from "./permission-events";
import { metaOf, type FactRow } from "../model";
import type { Draft, DraftTransaction } from "./types";
import { builderSessions, factRevisions, facts as factsTable, layouts, profileHeads } from "../db";
import { and, desc, eq, ne } from "drizzle-orm";
import { THEME } from "./layout";
import { getBlock, type LayoutNode, type LensConfig } from "@jiaoji/schema";
import type { ProfileRuntime } from "./runtime";

export async function ensureSession(transaction: DraftTransaction, userId: string, lock = false) {
  await transaction.insert(builderSessions).values({ userId }).onConflictDoNothing();
  const base = transaction.select().from(builderSessions).where(eq(builderSessions.userId, userId));
  const [row] = await (lock ? base.for("update") : base);
  return row!;
}

export function inInterview(row: FactRow, selection?: Draft["selection"]) {
  if (!selection) return true;
  // 旧通用草稿也可能有“这次来”。不能拿它当作当前活动的可改写栏目。
  if (!row.eventId) return !selection.event || !getBlock(row.blockType)?.eventScoped;
  return Boolean(
    row.eventId === selection.event?.id &&
    selection.admissionId &&
    metaOf(row).admissionId === selection.admissionId,
  );
}

/** “这次来”每场独占一个栏目。其他场次的栏目留在版式里，不能选中、改写或顺带发布。 */
function scopeDraft(draft: Draft, selection?: Draft["selection"]) {
  if (!selection) return draft;
  const hidden = new Set<string>();
  for (const [id, row] of draft.rows) {
    if (inInterview(row, selection)) continue;
    hidden.add(id);
    draft.rows.delete(id);
  }
  draft.selection = selection;
  const preserved: NonNullable<Draft["preserved"]> = [];
  draft.nodes = draft.nodes.filter((node, index) => {
    if (!node.factIds.some((id) => hidden.has(id))) return true;
    preserved.push({ index, node });
    return false;
  });
  draft.preserved = preserved;
  return draft;
}

function savedNodes(draft: Draft) {
  const nodes = draft.nodes.slice();
  for (const { index, node } of draft.preserved ?? []) nodes.splice(index, 0, node);
  return nodes;
}

export async function loadDraft(
  transaction: DraftTransaction,
  userId: string,
  selection?: Draft["selection"],
): Promise<Draft> {
  const rows = await transaction
    .select()
    .from(factsTable)
    .where(and(eq(factsTable.userId, userId), ne(factsTable.status, "withdrawn")));
  const [layout] = await transaction
    .select()
    .from(layouts)
    .where(and(eq(layouts.userId, userId), eq(layouts.scope, "global")))
    .orderBy(desc(layouts.rev))
    .limit(1);
  return scopeDraft(
    {
      rev: layout?.rev ?? 0,
      template: layout?.template ?? "manual",
      theme: (layout?.theme as Record<string, unknown>) ?? { ...THEME },
      nodes: ((layout?.tree as LayoutNode[]) ?? [])
        .filter((n) => n.type !== "seeking")
        .map((n) => ({ ...n })),
      rows: new Map(
        rows
          .filter((row) => row.role !== "seek" && row.blockType !== "seeking")
          .map((r) => [r.id, r]),
      ),
      changed: new Map(),
      layoutChanged: false,
    },
    selection,
  );
}

async function saveRevisions(transaction: DraftTransaction, draft: Draft, actor: string) {
  for (const row of draft.changed.values()) {
    await transaction
      .insert(factsTable)
      .values(row)
      .onConflictDoUpdate({ target: factsTable.id, set: row });
    await transaction.insert(factRevisions).values({
      factId: row.id,
      rev: row.rev,
      text: row.text,
      data: row.data,
      audience: row.audience,
      aiUse: row.aiUse,
      actor,
    });
  }
}

async function saveLayout(
  transaction: DraftTransaction,
  userId: string,
  draft: Draft,
  actor: string,
) {
  if (draft.changed.size || draft.layoutChanged || draft.rev === 0) {
    draft.rev += 1;
    await transaction.insert(layouts).values({
      userId,
      scope: "global",
      rev: draft.rev,
      template: draft.template,
      theme: draft.theme,
      tree: savedNodes(draft),
      actor,
    });
    await transaction
      .insert(profileHeads)
      .values({ userId, scope: "global", draftLayoutRev: draft.rev })
      .onConflictDoUpdate({
        target: [profileHeads.userId, profileHeads.scope],
        set: { draftLayoutRev: draft.rev },
      });
  }
}

/** 落库：改动过的事实（带修订记录）、新的版式版本、阶段 */
export async function save(
  runtime: ProfileRuntime,
  transaction: DraftTransaction,
  userId: string,
  draft: Draft,
  session: typeof builderSessions.$inferSelect,
  lens: LensConfig,
  actor: string,
) {
  const { clock } = runtime;

  await notifyPermissionChanges(transaction, userId, draft);
  await saveRevisions(transaction, draft, actor);
  await saveLayout(transaction, userId, draft, actor);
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
  void lens;
}
