import { factRevisions, facts as factsTable, layouts, profileHeads, publications } from "../db";
import { toFact, type FactRow } from "../model";
import type { ProfileRuntime } from "./runtime";
import { AUDIENCE_RANK, ProfileData, getBlock, type Fact, type LayoutNode } from "@jiaoji/schema";
import { ownerOf } from "./page";
import { and, eq, inArray } from "drizzle-orm";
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
    if (!row || row.status === "withdrawn") return [];
    return [{ ...fact, audience: stricter(fact.audience, row.audience) }];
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
    // 撤回立即生效：发布之后撤回的事实不再出现
    if (!row || row.status === "withdrawn") continue;
    const frozen = revisions.find((r) => r.factId === id && r.rev === rev);
    const fact = toFact({
      ...row,
      text: frozen?.text ?? row.text,
      data: frozen?.data ?? row.data,
      audience: stricter(frozen?.audience ?? row.audience, row.audience),
      aiUse: frozen?.aiUse ?? row.aiUse,
      status: "confirmed",
    });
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
): Promise<ProfileData | null> {
  const { db } = runtime;

  const [head] = await db
    .select()
    .from(profileHeads)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  if (!head?.publishedPubNo) return null;
  const [publication] = await db
    .select()
    .from(publications)
    .where(
      and(
        eq(publications.userId, userId),
        eq(publications.scope, "global"),
        eq(publications.pubNo, head.publishedPubNo),
      ),
    );
  if (!publication) return null;
  const revisionsByFact = publication.factRevs as Record<string, number>;
  const current = new Map(
    (await db.select().from(factsTable).where(eq(factsTable.userId, userId))).map((r) => [r.id, r]),
  );
  // 内容和版式冻结。撤回、收紧可见范围立即生效，放宽则需重新发布。
  return publication.pageData
    ? filteredPage(runtime, publication.pageData, current, userId)
    : readLegacyPage(runtime, userId, publication, revisionsByFact, current);
}

function stricter(a: Fact["audience"], b: Fact["audience"]) {
  return AUDIENCE_RANK[a] >= AUDIENCE_RANK[b] ? a : b;
}
