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

/** 需要在调用方事务里完成的写操作。拆进程后改为事件或幂等接口（13 第 5 节） */
export function createIdentityWriter(tx: Pick<Db, "select" | "insert">) {
  return {
    /** 锁住账号行，让同一个人的并发配额检查排队；返回账号状态 */
    async lockAccount(id: string): Promise<{ status: string; ageBand: string } | null> {
      const [row] = await tx
        .select({ status: users.status, ageBand: users.ageBand })
        .from(users)
        .where(eq(users.id, id))
        .for("update");
      return row ?? null;
    },
    /**
     * “允许用于推荐”默认开启（03 第 162 行）：从没有过推荐授权记录的人，记一条同意；
     * 本人关过（有撤销记录）就不再替他打开。
     */
    async recordDefaultMatchConsent(userId: string, at: Date): Promise<void> {
      const [recorded] = await tx
        .select({ purpose: consents.purpose })
        .from(consents)
        .where(and(eq(consents.userId, userId), eq(consents.purpose, "match")))
        .limit(1);
      if (recorded) return;
      await tx
        .insert(consents)
        .values({ userId, purpose: "match", policyVersion: "default-on-publish", grantedAt: at });
    },
  };
}
