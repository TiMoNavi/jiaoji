/**
 * identity 对其他模块开放的读接口（13 第 4 节）。其他模块不直接查它的表；
 * 拆成独立服务时，把这里换成 HTTP 客户端，调用方不用改。
 */
import { consents, userAvatars, users, type Db } from "@jiaoji/db";
import { and, eq, inArray, isNull } from "drizzle-orm";

export interface UserCard {
  id: string;
  displayName: string;
  handle: string | null;
  ageBand: string;
  status: string;
  avatarUpdatedAt: Date | null;
}

export function createIdentityReader(db: Pick<Db, "select">) {
  const card = () =>
    db
      .select({
        id: users.id,
        displayName: users.displayName,
        handle: users.handle,
        ageBand: users.ageBand,
        status: users.status,
        avatarUpdatedAt: userAvatars.updatedAt,
      })
      .from(users)
      .leftJoin(userAvatars, eq(userAvatars.userId, users.id));

  return {
    async cards(ids: string[]): Promise<Map<string, UserCard>> {
      if (!ids.length) return new Map();
      const rows = await card().where(inArray(users.id, ids));
      return new Map(rows.map((row) => [row.id, row]));
    },
    async card(id: string): Promise<UserCard | null> {
      const [row] = await card().where(eq(users.id, id));
      return row ?? null;
    },
    async byHandle(handle: string): Promise<UserCard | null> {
      const [row] = await card().where(eq(users.handle, handle));
      return row ?? null;
    },
    /** 这批人里当前同意用于推荐的 */
    async matchConsented(ids: string[]): Promise<Set<string>> {
      if (!ids.length) return new Set();
      const rows = await db
        .select({ userId: consents.userId })
        .from(consents)
        .where(
          and(
            inArray(consents.userId, ids),
            eq(consents.purpose, "match"),
            isNull(consents.revokedAt),
          ),
        );
      return new Set(rows.map((row) => row.userId));
    },
  };
}
