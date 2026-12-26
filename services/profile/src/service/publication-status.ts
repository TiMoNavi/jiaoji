import type { Db } from "@jiaoji/db";
import { profileHeads, publications } from "../db";
import { and, eq } from "drizzle-orm";

export async function publicationDate(db: Db, userId: string) {
  const [head] = await db
    .select({ publishedPubNo: profileHeads.publishedPubNo })
    .from(profileHeads)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  if (!head) return undefined;
  if (!head.publishedPubNo) return null;
  const [publication] = await db
    .select({ at: publications.publishedAt })
    .from(publications)
    .where(
      and(
        eq(publications.userId, userId),
        eq(publications.scope, "global"),
        eq(publications.pubNo, head.publishedPubNo),
      ),
    );
  return publication?.at ?? null;
}

export async function unpublish(db: Db, userId: string) {
  await db
    .update(profileHeads)
    .set({ publishedPubNo: null })
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
}
