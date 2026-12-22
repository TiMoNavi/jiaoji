/** profile 对其他模块开放的读接口（13 第 4 节）。 */
import { profileHeads, type Db } from "@jiaoji/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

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
  };
}
