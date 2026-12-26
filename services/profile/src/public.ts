import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
/** profile 对其他模块开放的读接口（13 第 4 节）。 */
import { builderSessions, layouts, profileSnapshots } from "./db";
import { factRevisions, facts as factsTable, profileHeads, publications } from "./db";
import { type Db } from "@jiaoji/db";
import { releasedRevision } from "./service/published-facts";
import type { FactRole } from "@jiaoji/schema";
import { and, eq, inArray } from "drizzle-orm";
import {
  currentPublication,
  publicationList,
  publicationStatus,
} from "./service/publication-status";
import { type PublishedFact } from "@jiaoji/server";

export type { PublishedFact } from "@jiaoji/server";
import { createProfileService, publicationDate, unpublish } from "./service";
import type { ServiceOptions } from "./service";

type ProfileReader = Pick<Db, "select">;
async function publishedRevisions(db: ProfileReader, ids: string[]) {
  const rows = await db
    .select({ userId: publications.userId, revisions: publications.factRevs })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
  return new Map(rows.map((row) => [row.userId, row.revisions as Record<string, number>]));
}

async function frozenFacts(db: ProfileReader, frozen: Map<string, Record<string, number>>) {
  const factIds = [...new Set([...frozen.values()].flatMap((revs) => Object.keys(revs)))];
  const rows = factIds.length
    ? await db.select().from(factsTable).where(inArray(factsTable.id, factIds))
    : [];
  const revisions = factIds.length
    ? await db.select().from(factRevisions).where(inArray(factRevisions.factId, factIds))
    : [];
  const row = new Map(rows.map((r) => [r.id, r]));
  const revision = new Map(revisions.map((r) => [`${r.factId}#${r.rev}`, r]));
  return { row, revision };
}

function factsForOwner(
  id: string,
  revs: Record<string, number>,
  { row, revision }: Awaited<ReturnType<typeof frozenFacts>>,
) {
  const items: PublishedFact[] = [];
  for (const [factId, rev] of Object.entries(revs)) {
    const current = row.get(factId);
    if (!current || current.userId !== id || current.blockType === "contact") continue;
    const released = releasedRevision(current, rev, revision.get(`${factId}#${rev}`));
    if (!released) continue;
    items.push({
      id: factId,
      role: current.role as FactRole,
      block: current.blockType,
      text: released.text,
      data: released.data,
      policy: {
        audience: released.audience,
        aiUse: released.aiUse,
        eventId: current.eventId,
        status: "confirmed",
      },
    });
  }
  return items;
}

export function createPublicationReader(db: Pick<Db, "select">) {
  return {
    /** 这批人里发布过画像的 */
    async publishedUserIds(ids: string[]): Promise<Set<string>> {
      return new Set((await publicationList(db, ids)).ids);
    },
    publicationList: (ids: string[]) => publicationList(db, ids),
    /** 这批人已发布的事实；没发布过的人不在结果里。撤回和收紧可见范围立即生效 */
    async publishedFacts(ids: string[]): Promise<Map<string, PublishedFact[]>> {
      const out = new Map<string, PublishedFact[]>();
      if (!ids.length) return out;
      const frozen = await publishedRevisions(db, ids);
      const snapshots = await frozenFacts(db, frozen);
      for (const id of ids) {
        const revs = frozen.get(id);
        if (!revs) continue;
        out.set(id, factsForOwner(id, revs, snapshots));
      }
      return out;
    },
  };
}

/** 一个人发布页面的组装视图，读者裁剪由调用方做 */
export function createPublishedPageReader(db: Db, options: ServiceOptions) {
  const profiles = createProfileService(db, options);
  return (userId: string) => profiles.published(userId);
}

/**
 * profile 的内部接口。`page` 在单独部署时传本进程配好的服务（历史发布记录要按活动镜头组装）。
 */
export function createProfileApi(
  db: Db,
  {
    page,
  }: {
    page: ReturnType<typeof createPublishedPageReader>;
    clock?: () => Date;
  },
): InternalApi<typeof PROFILE_INTERNAL> {
  const reader = createPublicationReader(db);
  const control = createPublicationControl(db);
  return {
    async publishedFacts({ ids }) {
      const found = await reader.publishedFacts(ids);
      return { people: [...found].map(([user_id, facts]) => ({ user_id, facts })) };
    },
    async publishedPage({ user_id }) {
      return { page: await page(user_id) };
    },
    async publishedUserIds({ ids }) {
      return reader.publicationList(ids);
    },
    async publishedAt({ user_id }) {
      const row = await publicationStatus(db, user_id);
      return { at: row?.at ?? null, public_page: row?.publicPage === true };
    },
    async unpublish({ user_id }) {
      await control.unpublish(user_id);
      return {};
    },
  };
}

/** 本人对自己发布状态的查询和撤下 */
export function createPublicationControl(db: Db) {
  return {
    publishedAt: (userId: string) => publicationDate(db, userId),
    unpublish: (userId: string) =>
      db.transaction(async (tx) => unpublish(tx as unknown as Db, userId)),
  };
}

/** 删掉一个人的全部画像数据：事实、历史版本、版式、发布记录 */
export async function eraseProfile(db: Pick<Db, "select" | "delete">, userId: string) {
  const own = db
    .select({ id: factsTable.id })
    .from(factsTable)
    .where(eq(factsTable.userId, userId));
  await db.delete(factRevisions).where(inArray(factRevisions.factId, own));
  for (const table of [
    builderSessions,
    profileHeads,
    publications,
    layouts,
    factsTable,
    profileSnapshots,
  ]) {
    await db.delete(table).where(eq(table.userId, userId));
  }
}
