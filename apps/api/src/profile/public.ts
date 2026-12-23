import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
/** profile 对其他模块开放的读接口（13 第 4 节）。 */
import { builderSessions, layouts, profileSnapshots } from "@jiaoji/db";
import {
  factRevisions,
  facts as factsTable,
  onboardingProfiles,
  profileHeads,
  publications,
  type Db,
} from "@jiaoji/db";
import type { PolicyFact } from "@jiaoji/policy";
import { AUDIENCE_RANK, type FactRole } from "@jiaoji/schema";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { redactContacts } from "../shared/privacy";
import { createProfileService, publicationDate, unpublish } from "./service";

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

/**
 * profile 的内部接口。`page` 在单独部署时传本进程配好的服务（历史发布记录要按活动镜头组装）。
 */
export function createProfileApi(
  db: Db,
  {
    page = createPublishedPageReader(db),
    clock = () => new Date(),
  }: {
    page?: ReturnType<typeof createPublishedPageReader>;
    clock?: () => Date;
  } = {},
): InternalApi<typeof PROFILE_INTERNAL> {
  const reader = createPublicationReader(db);
  const onboarding = createOnboarding(db);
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
      return { ids: [...(await reader.publishedUserIds(ids))] };
    },
    async publishedAt({ user_id }) {
      return { at: (await control.publishedAt(user_id)) ?? null };
    },
    async unpublish({ user_id }) {
      await control.unpublish(user_id);
      return {};
    },
    onboarding: ({ user_id }) => onboarding.get(user_id),
    saveOnboarding: ({ user_id, data }) => onboarding.save(user_id, data, clock()),
  };
}

/** 进场资料：服务端持久化，换设备后仍能交给画像对话。写入前脱敏，联系方式不进 AI 上下文。 */
export function createOnboarding(db: Db) {
  return {
    async get(userId: string) {
      const [row] = await db
        .select()
        .from(onboardingProfiles)
        .where(eq(onboardingProfiles.userId, userId));
      return { profile: row?.data ?? null, updated_at: row?.updatedAt.toISOString() ?? null };
    },
    async save(
      userId: string,
      data: {
        name: string;
        role: string;
        skills: string[];
        interests: string[];
        material: string;
      },
      now: Date,
    ) {
      const redact = (value: string) => redactContacts(value).text;
      const safe = {
        name: redact(data.name),
        role: redact(data.role),
        skills: data.skills.map(redact),
        interests: data.interests.map(redact),
        material: redact(data.material),
      };
      await db
        .insert(onboardingProfiles)
        .values({ userId, data: safe, completedAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: onboardingProfiles.userId,
          set: { data: safe, completedAt: now, updatedAt: now },
        });
      return { profile: safe, updated_at: now.toISOString() };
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

/** 删掉一个人的全部画像数据：事实、历史版本、版式、发布记录、进场资料 */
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
    onboardingProfiles,
    profileSnapshots,
  ]) {
    await db.delete(table).where(eq(table.userId, userId));
  }
}
