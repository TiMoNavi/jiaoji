import type { Db } from "@jiaoji/db";
import { profileHeads, publications } from "../db";
import { and, eq, inArray } from "drizzle-orm";

type PublicationReader = Pick<Db, "select">;

/** 授权跟当前发布号一起读取，旧版本的公开选择不能授权新版。 */
export const currentPublication = and(
  eq(publications.userId, profileHeads.userId),
  eq(publications.scope, profileHeads.scope),
  eq(publications.pubNo, profileHeads.publishedPubNo),
);

export async function publicationStatus(db: PublicationReader, userId: string) {
  const [row] = await db
    .select({ at: publications.publishedAt, publicPage: publications.publicPage })
    .from(profileHeads)
    .leftJoin(publications, currentPublication)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  return row;
}

export async function publicationDate(db: Db, userId: string) {
  return (await publicationStatus(db, userId))?.at;
}

export async function publicationList(db: PublicationReader, ids: string[]) {
  if (!ids.length) return { ids: [], public_ids: [] };
  const rows = await db
    .select({ userId: publications.userId, publicPage: publications.publicPage })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
  return {
    ids: rows.map((row) => row.userId),
    public_ids: rows.filter((row) => row.publicPage).map((row) => row.userId),
  };
}

export async function unpublish(db: Db, userId: string) {
  await db
    .update(profileHeads)
    .set({ publishedPubNo: null })
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
}
