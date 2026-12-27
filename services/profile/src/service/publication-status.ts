import { type Db, outbox } from "@jiaoji/db";
import { outboxMessage, ProfileOwner } from "@jiaoji/schema";
import { profileHeads, publications } from "../db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { containsContact } from "../model";
import { hasCustomAvatar } from "./photo-view";

type PublicationReader = Pick<Db, "select">;

/** 授权跟当前发布号一起读取，旧版本的公开选择不能授权新版。 */
export const currentPublication = and(
  eq(publications.userId, profileHeads.userId),
  eq(publications.scope, profileHeads.scope),
  eq(publications.pubNo, profileHeads.publishedPubNo),
);

/** 只取本人确认发布时的姓名。早期没有快照的记录没有授权使用当前账号昵称。 */
export const snapshotName = sql<unknown>`${publications.pageData}->'owner'->'displayName'`;

export function publicationName(value: unknown) {
  const name = ProfileOwner.shape.displayName.safeParse(value);
  if (!name.success || !name.data.trim() || containsContact(name.data)) return "个人主页";
  return name.data;
}

export async function publicationSummary(db: PublicationReader, userId: string) {
  const custom = await hasCustomAvatar(db, userId);
  const [row] = await db
    .select({
      at: publications.publishedAt,
      public_page: publications.publicPage,
      pub_no: publications.pubNo,
      name: snapshotName,
    })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  if (!row) return null;
  const { name, ...status } = row;
  return { ...status, custom_avatar: custom, display_name: publicationName(name) };
}

export async function publicationStatus(db: PublicationReader, userId: string) {
  const [row] = await db
    .select({
      at: publications.publishedAt,
      publicPage: publications.publicPage,
      pubNo: publications.pubNo,
      draftRev: profileHeads.draftLayoutRev,
    })
    .from(profileHeads)
    .leftJoin(publications, currentPublication)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  return row;
}

export async function publicationDate(db: Db, userId: string) {
  return (await publicationStatus(db, userId))?.at;
}

export async function publicationVersions(db: PublicationReader, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select({
      userId: publications.userId,
      publicPage: publications.publicPage,
      pubNo: publications.pubNo,
      draftRev: profileHeads.draftLayoutRev,
    })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
}

export async function publicationList(db: PublicationReader, ids: string[]) {
  const rows = await publicationVersions(db, ids);
  return {
    ids: rows.map((row) => row.userId),
    public_ids: rows.filter((row) => row.publicPage).map((row) => row.userId),
  };
}

export async function unpublish(db: Db, userId: string) {
  const own = and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global"));
  const [head] = await db
    .select({ pubNo: profileHeads.publishedPubNo })
    .from(profileHeads)
    .where(own)
    .for("update");
  if (!head?.pubNo) return;
  const [row] = await db
    .select({ revs: publications.factRevs })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(own);
  await db.update(profileHeads).set({ publishedPubNo: null }).where(own);
  const fact_ids = Object.keys(row?.revs ?? {});
  if (!fact_ids.length) return;
  await db.insert(outbox).values(
    outboxMessage("profile.withdrawn", userId, {
      user_id: userId,
      fact_ids,
    }),
  );
}
