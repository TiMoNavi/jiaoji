/** contact 对其他模块开放的读接口（13 第 4 节）。只回答关系，不给联系方式。 */
import { contactGrants, type Db } from "@jiaoji/db";
import { and, eq, or } from "drizzle-orm";

export function createConnectionReader(db: Pick<Db, "select">) {
  return {
    /** 两人是否已经交换过联系方式 */
    async connected(a: string, b: string): Promise<boolean> {
      const [hit] = await db
        .select({ id: contactGrants.id })
        .from(contactGrants)
        .where(
          and(
            eq(contactGrants.status, "accepted"),
            or(
              and(eq(contactGrants.requesterId, a), eq(contactGrants.targetId, b)),
              and(eq(contactGrants.requesterId, b), eq(contactGrants.targetId, a)),
            ),
          ),
        )
        .limit(1);
      return Boolean(hit);
    },
  };
}
