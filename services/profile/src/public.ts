import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
/** profile 对其他模块开放的读接口（13 第 4 节）。 */
import { builderSessions, layouts, profileSnapshots } from "./db";
import { factRevisions, facts as factsTable, profileHeads, publications } from "./db";
import { type Db } from "@jiaoji/db";
import { profileHome } from "./service/home";
import { storySources } from "./service/story-sources";
import { ownDraftExcerpt } from "./service/own-draft-excerpt";
import { interviewSelection } from "./service/materials";
import { verifiedEvent } from "./service/event";
import { releasedPeople } from "./service/evidence-reader";
import { hasCustomAvatar } from "./service/photo-view";
import { matchReader, type MatchAccess } from "./service/match-reader";
import { eq, inArray } from "drizzle-orm";
import {
  publicationList,
  publicationStatus,
  publicationSummary,
} from "./service/publication-status";
import { type PublishedFact } from "@jiaoji/server";

export type { PublishedFact } from "@jiaoji/server";
import { createProfileService, publicationDate, unpublish } from "./service";
import type { ServiceOptions } from "./service";

export function createPublicationReader(db: Pick<Db, "select">) {
  return {
    /** 这批人里发布过画像的 */
    async publishedUserIds(ids: string[]): Promise<Set<string>> {
      return new Set((await publicationList(db, ids)).ids);
    },
    publicationList: (ids: string[]) => publicationList(db, ids),
    /** 这批人已发布的事实；没发布过的人不在结果里。撤回和收紧可见范围立即生效 */
    async publishedFacts(ids: string[]): Promise<Map<string, PublishedFact[]>> {
      const people = await releasedPeople(db, ids);
      return new Map([...people].map(([id, record]) => [id, record.facts]));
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
  access: MatchAccess & { clock?: () => Date },
): InternalApi<typeof PROFILE_INTERNAL> {
  const reader = createPublicationReader(db);
  const control = createPublicationControl(db);
  return {
    ...matchReader(db, access),
    ownDraftExcerpt: ({ user_id }) => ownDraftExcerpt(db, access, user_id),
    storySources: (input) => storySources(db, access, input),
    home: ({ user_id }) => profileHome(db, user_id),
    publishedSummary: ({ user_id }) => publicationSummary(db, user_id),
    async interviewSelection({ user_id, event_id }) {
      if (!event_id) return interviewSelection(db, user_id);
      const event = await verifiedEvent(access.signups, user_id, event_id);
      if (!event) return { material_ids: [], event: null };
      const materials = await interviewSelection(db, user_id);
      const verified = await verifiedEvent(access.signups, user_id, event_id);
      if (!verified || verified.admission_id !== event.admission_id)
        return { material_ids: [], event: null };
      return { ...materials, event: verified };
    },
    async publishedUserIds({ ids }) {
      return reader.publicationList(ids);
    },
    async publishedAt({ user_id }) {
      const row = await publicationStatus(db, user_id);
      const custom = await hasCustomAvatar(db, user_id);
      return {
        at: row?.at ?? null,
        public_page: row?.publicPage === true,
        ...(custom ? { custom_avatar: true } : {}),
      };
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
