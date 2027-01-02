import { createHash, randomBytes } from "node:crypto";
import { identityFlows, identityRateLimits, identitySessions, users } from "../db";
import type { Db } from "@jiaoji/db";
import { and, eq, gt, lte, sql } from "drizzle-orm";

const opaqueToken = () => randomBytes(32).toString("base64url");
const fingerprint = (value: string) => createHash("sha256").update(value).digest("hex");

function flowStore(db: Db, clock: () => Date) {
  const validFlow = (token: string) =>
    and(eq(identityFlows.tokenHash, fingerprint(token)), gt(identityFlows.expiresAt, clock()));
  return {
    async issueFlow<T>(payload: T, lifetime: number) {
      const token = opaqueToken();
      const now = clock();
      await db.transaction(async (tx) => {
        await tx.delete(identityFlows).where(lte(identityFlows.expiresAt, now));
        await tx.insert(identityFlows).values({
          tokenHash: fingerprint(token),
          payload: JSON.stringify(payload),
          expiresAt: new Date(now.getTime() + lifetime),
        });
      });
      return token;
    },
    async readFlow<T>(token: string) {
      const [row] = await db
        .select({ payload: identityFlows.payload })
        .from(identityFlows)
        .where(validFlow(token));
      return row ? (JSON.parse(row.payload) as T) : null;
    },
    async consumeFlow<T>(token: string) {
      const [row] = await db
        .delete(identityFlows)
        .where(validFlow(token))
        .returning({ payload: identityFlows.payload });
      return row ? (JSON.parse(row.payload) as T) : null;
    },
  };
}

function sessionStore(db: Db, clock: () => Date) {
  return {
    async issueSession(userId: string, lifetime: number) {
      const token = opaqueToken();
      const now = clock();
      await db.transaction(async (tx) => {
        await tx.delete(identitySessions).where(lte(identitySessions.expiresAt, now));
        await tx.insert(identitySessions).values({
          userId,
          tokenHash: fingerprint(token),
          expiresAt: new Date(now.getTime() + lifetime),
        });
      });
      return token;
    },
    async session(token: string) {
      const [row] = await db
        .select({ account: users })
        .from(identitySessions)
        .innerJoin(users, eq(users.id, identitySessions.userId))
        .where(
          and(
            eq(identitySessions.tokenHash, fingerprint(token)),
            gt(identitySessions.expiresAt, clock()),
            eq(users.status, "active"),
          ),
        );
      return row?.account ?? null;
    },
    async revokeSession(token: string) {
      await db.delete(identitySessions).where(eq(identitySessions.tokenHash, fingerprint(token)));
    },
  };
}

export function createAuthStore(db: Db, clock = () => new Date()) {
  return {
    ...flowStore(db, clock),
    ...sessionStore(db, clock),
    async allow(key: string, max: number, window: number) {
      const now = clock();
      const expiresAt = new Date(now.getTime() + window);
      // 原生 SQL 里的时间要自己转成字符串：postgres 驱动不收 Date，内存库 PGlite 会收，测试里发现不了
      const nowText = sql`${now.toISOString()}::timestamptz`;
      const expiresText = sql`${expiresAt.toISOString()}::timestamptz`;
      const [counter] = await db
        .insert(identityRateLimits)
        .values({ key, count: 1, expiresAt })
        .onConflictDoUpdate({
          target: identityRateLimits.key,
          set: {
            count: sql`case when ${identityRateLimits.expiresAt} <= ${nowText} then 1
              else least(${identityRateLimits.count} + 1, ${max + 1}) end`,
            expiresAt: sql`case when ${identityRateLimits.expiresAt} <= ${nowText}
              then ${expiresText} else ${identityRateLimits.expiresAt} end`,
          },
        })
        .returning({ count: identityRateLimits.count });
      return Boolean(counter && counter.count <= max);
    },
  };
}
