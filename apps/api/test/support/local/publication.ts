import type { Db } from "@jiaoji/db";
import { profileHeads, publications } from "@jiaoji/profile/db";
import { eq } from "drizzle-orm";

/** 除画像服务自身的测试外，只需准备发布版本和对应的可见范围。 */
export async function publishProfile(db: Db, userId: string, publicPage?: boolean) {
  const scope = "global";
  await db.insert(publications).values({
    userId,
    scope,
    pubNo: 1,
    layoutRev: 1,
    factRevs: {},
    ...(publicPage === undefined ? {} : { publicPage }),
  });
  await db.insert(profileHeads).values({ userId, scope, draftLayoutRev: 1, publishedPubNo: 1 });
}

export async function withdrawProfile(db: Db, userId: string) {
  await db
    .update(profileHeads)
    .set({ publishedPubNo: null })
    .where(eq(profileHeads.userId, userId));
}
