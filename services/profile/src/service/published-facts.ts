import { AI_USES, AUDIENCE_RANK, type Fact } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { factRevisions, facts, profileHeads, publications } from "../db";
import type { FactRow } from "../model";
import { currentPublication } from "./publication-status";
import { releasedData } from "./photo-view";

type SavedPermissions = {
  audience: Fact["audience"] | null;
  aiUse: string[] | null;
};
type Revision = typeof factRevisions.$inferSelect;

/** 草稿中先收紧再放宽时，旧版本仍以曾经收紧的范围为限，直至本人重发。 */
export async function permissionHistory(db: Pick<Db, "select">, ids: string[]) {
  const history = new Map<string, Revision[]>();
  if (!ids.length) return history;
  const publishedRev = sql<number>`(${publications.factRevs} ->> ${facts.id})::integer`;
  const rows = await db
    .select({ revision: factRevisions })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .innerJoin(facts, eq(facts.userId, profileHeads.userId))
    .innerJoin(
      factRevisions,
      and(eq(factRevisions.factId, facts.id), gte(factRevisions.rev, publishedRev)),
    )
    .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
  for (const { revision } of rows) {
    const list = history.get(revision.factId) ?? [];
    list.push(revision);
    history.set(revision.factId, list);
  }
  return history;
}

/** 旧记录没有保存授权时不推定公开。 */
export function releasedPermissions(
  current: FactRow,
  saved: SavedPermissions,
  changes: SavedPermissions[] = [],
) {
  let audience = current.audience;
  const history = [saved, ...changes];
  for (const item of history) {
    const level = item.audience ?? "owner";
    if (AUDIENCE_RANK[level] > AUDIENCE_RANK[audience]) audience = level;
  }
  const aiUse = AI_USES.filter(
    (use) => current.aiUse.includes(use) && history.every((r) => r.aiUse?.includes(use)),
  );
  return { audience, aiUse };
}

export function releasedRevision(
  current: FactRow,
  rev: number,
  saved?: Revision,
  changes: Revision[] = [],
) {
  if (current.status === "withdrawn") return null;
  if (current.rev === rev && current.status !== "confirmed") return null;
  if (current.rev !== rev && (saved?.text == null || saved.data == null)) return null;
  const data = releasedData(current.blockType, saved?.data ?? current.data, current.data);
  if (!data) return null;
  return {
    text: saved?.text ?? current.text,
    data,
    ...releasedPermissions(current, saved ?? current, changes),
  };
}
