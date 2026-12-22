/** profile 对其他模块开放的读接口（13 第 4 节）。 */
import {
  factRevisions,
  facts as factsTable,
  profileHeads,
  publications,
  type Db,
} from "@jiaoji/db";
import type { PolicyFact } from "@jiaoji/policy";
import { AUDIENCE_RANK, type FactRole } from "@jiaoji/schema";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { createProfileService } from "./service";

/** 一条已发布（冻结修订）的事实，带权限判定要用的字段；不做权限判断 */
export interface PublishedFact {
  id: string;
  role: FactRole;
  block: string;
  text: string;
  data: unknown;
  policy: PolicyFact;
}

export function createPublicationReader(db: Pick<Db, "select">) {
  return {
    /** 这批人里发布过画像的 */
    async publishedUserIds(ids: string[]): Promise<Set<string>> {
      if (!ids.length) return new Set();
      const rows = await db
        .select({ userId: profileHeads.userId })
        .from(profileHeads)
        .where(
          and(
            inArray(profileHeads.userId, ids),
            eq(profileHeads.scope, "global"),
            isNotNull(profileHeads.publishedPubNo),
          ),
        );
      return new Set(rows.map((row) => row.userId));
    },
    /** 这批人已发布的事实；没发布过的人不在结果里。撤回和收紧可见范围立即生效 */
    async publishedFacts(ids: string[]): Promise<Map<string, PublishedFact[]>> {
      const out = new Map<string, PublishedFact[]>();
      if (!ids.length) return out;
      const heads = await db
        .select()
        .from(profileHeads)
        .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
      const pubNo = new Map(
        heads.flatMap((h) => (h.publishedPubNo ? [[h.userId, h.publishedPubNo] as const] : [])),
      );
      const pubs = pubNo.size
        ? await db
            .select({
              userId: publications.userId,
              pubNo: publications.pubNo,
              factRevs: publications.factRevs,
            })
            .from(publications)
            .where(
              and(
                inArray(publications.userId, [...pubNo.keys()]),
                eq(publications.scope, "global"),
              ),
            )
        : [];
      const currentPubs = pubs.filter((p) => pubNo.get(p.userId) === p.pubNo);
      const frozen = new Map(
        currentPubs.map((p) => [p.userId, p.factRevs as Record<string, number>] as const),
      );
      const factIds = [...new Set([...frozen.values()].flatMap((revs) => Object.keys(revs)))];
      const rows = factIds.length
        ? await db.select().from(factsTable).where(inArray(factsTable.id, factIds))
        : [];
      const revisions = factIds.length
        ? await db.select().from(factRevisions).where(inArray(factRevisions.factId, factIds))
        : [];
      const row = new Map(rows.map((r) => [r.id, r]));
      const revision = new Map(revisions.map((r) => [`${r.factId}#${r.rev}`, r]));

      for (const id of ids) {
        const revs = frozen.get(id);
        if (!revs) continue;
        const items: PublishedFact[] = [];
        for (const [factId, rev] of Object.entries(revs)) {
          const current = row.get(factId);
          if (!current || current.userId !== id || current.status === "withdrawn") continue;
          if (current.blockType === "contact") continue;
          const snapshot = revision.get(`${factId}#${rev}`);
          const revisionAudience = snapshot?.audience ?? current.audience;
          const audience =
            AUDIENCE_RANK[current.audience] > AUDIENCE_RANK[revisionAudience]
              ? current.audience
              : revisionAudience;
          items.push({
            id: factId,
            role: current.role as FactRole,
            block: current.blockType,
            text: snapshot?.text ?? current.text,
            data: snapshot?.data ?? current.data,
            policy: {
              audience,
              aiUse: (snapshot?.aiUse ?? current.aiUse) as PolicyFact["aiUse"],
              eventId: current.eventId,
              status: current.status as PolicyFact["status"],
            },
          });
        }
        out.set(id, items);
      }
      return out;
    },
  };
}

/** 一个人发布页面的组装视图，读者裁剪由调用方做 */
export function createPublishedPageReader(db: Db) {
  const profiles = createProfileService(db);
  return (userId: string) => profiles.published(userId);
}
