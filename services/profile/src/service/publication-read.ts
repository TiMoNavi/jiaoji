import { factRevisions, facts as factsTable, layouts, profileHeads, publications } from "../db";
import { toFact, type FactRow } from "../model";
import type { ProfileRuntime } from "./runtime";
import { ProfileData, getBlock, type Fact, type LayoutNode } from "@jiaoji/schema";
import { ownerOf } from "./page";
import { and, eq, inArray } from "drizzle-orm";
import { releasedPermissions, releasedRevision } from "./published-facts";
import { currentPublication } from "./publication-status";
import { ensureSession } from "./draft";
import { lensFor } from "./lens";
import { THEME } from "./layout";

type Publication = typeof publications.$inferSelect;

type CurrentFacts = Map<string, FactRow>;

async function filteredPage(
  runtime: ProfileRuntime,
  pageData: unknown,
  current: CurrentFacts,
  userId: string,
) {
  const { identity } = runtime;

  const page = ProfileData.parse(pageData);
  const facts = page.facts.flatMap((fact) => {
    const row = current.get(fact.id);
    if (!row || row.status === "withdrawn" || fact.status !== "confirmed") return [];
    return [{ ...fact, ...releasedPermissions(row, fact) }];
  });
  const ids = new Set(facts.map((f) => f.id));
  const blocks = page.layout.blocks.map((node) => ({
    ...node,
    factIds: node.factIds.filter((id) => ids.has(id)),
  }));
  return {
    ...page,
    owner: ownerOf(await identity.card(userId)),
    facts,
    layout: { ...page.layout, blocks },
  };
}

type RevisionRow = typeof factRevisions.$inferSelect;

function readLegacyItems(
  current: CurrentFacts,
  revisionsByFact: Record<string, number>,
  revisions: RevisionRow[],
) {
  const items: Fact[] = [];
  for (const [id, rev] of Object.entries(revisionsByFact)) {
    const row = current.get(id);
    if (!row) continue;
    const frozen = revisions.find((item) => item.factId === id && item.rev === rev);
    const released = releasedRevision(row, rev, frozen);
    if (!released) continue;
    const fact = toFact({ ...row, ...released, rev, status: "confirmed" });
    if (getBlock(fact.block)?.item?.safeParse(fact.data).success) items.push(fact);
  }
  return items;
}

async function legacyLayout(
  runtime: ProfileRuntime,
  userId: string,
  publication: Publication,
  revisionsByFact: Record<string, number>,
) {
  const { db } = runtime;

  const [layout] = await db
    .select()
    .from(layouts)
    .where(
      and(
        eq(layouts.userId, userId),
        eq(layouts.scope, "global"),
        eq(layouts.rev, publication.layoutRev),
      ),
    );
  const revisions = await db
    .select()
    .from(factRevisions)
    .where(inArray(factRevisions.factId, Object.keys(revisionsByFact)));
  return { layout, revisions };
}

// 兼容尚未存储页面的历史发布记录。
async function readLegacyPage(
  runtime: ProfileRuntime,
  userId: string,
  publication: Publication,
  revisionsByFact: Record<string, number>,
  current: CurrentFacts,
) {
  const { identity, db } = runtime;

  const { layout, revisions } = await legacyLayout(runtime, userId, publication, revisionsByFact);
  const items = readLegacyItems(current, revisionsByFact, revisions);
  const ids = new Set(items.map((f) => f.id));
  const owner = ownerOf(await identity.card(userId));
  const session = await ensureSession(db, userId);
  const { lens } = await lensFor(runtime, userId, session);
  return ProfileData.parse({
    schemaVersion: 2,
    owner,
    scope: "global",
    lens: lens.lens,
    layout: {
      template: layout?.template ?? "manual",
      theme: layout?.theme ?? { ...THEME },
      blocks: ((layout?.tree as LayoutNode[]) ?? []).map((n) => ({
        ...n,
        factIds: n.factIds.filter((id) => ids.has(id)),
      })),
    },
    facts: items,
    meta: { publishedNo: publication.pubNo, updatedAt: publication.publishedAt.toISOString() },
  });
}

/** 已发布的版本（冻结的事实修订 + 冻结的版式），本人视图；给别人看要再过 filterProfile */
export async function published(
  runtime: ProfileRuntime,
  userId: string,
  publicOnly = false,
): Promise<ProfileData | null> {
  const { db } = runtime;
  const [row] = await db
    .select({ publication: publications })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  const publication = row?.publication;
  if (!publication || (publicOnly && !publication.publicPage)) return null;
  const revisionsByFact = publication.factRevs as Record<string, number>;
  const current = new Map(
    (await db.select().from(factsTable).where(eq(factsTable.userId, userId))).map((r) => [r.id, r]),
  );
  // 内容和版式冻结。撤回、收紧可见范围立即生效，放宽则需重新发布。
  return publication.pageData
    ? filteredPage(runtime, publication.pageData, current, userId)
    : readLegacyPage(runtime, userId, publication, revisionsByFact, current);
}
