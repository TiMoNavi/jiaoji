import { AppError } from "@jiaoji/server";
import { identifierDigest, normalizePhone } from "../auth/logto";
/**
 * identity 对其他模块开放的读接口（13 第 4 节）。其他模块不直接查它的表；
 * 拆成独立服务时，把这里换成 HTTP 客户端，调用方不用改。
 */
import type { IDENTITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import type { UserCard } from "@jiaoji/server";

export { cardReader, identityDirectory, remoteSession } from "@jiaoji/server";
export type { CardReader, IdentityDirectory, UserCard } from "@jiaoji/server";
import { handleRedirects, identitySessions } from "../db";
import { consents, identities, userAvatars, users } from "../db";
import { type Db } from "@jiaoji/db";
import { and, eq, inArray, isNull, isNotNull } from "drizzle-orm";

function cardQuery(db: Pick<Db, "select">) {
  return db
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
}

export function createIdentityReader(db: Pick<Db, "select">) {
  return {
    async cards(ids: string[]): Promise<Map<string, UserCard>> {
      if (!ids.length) return new Map();
      const rows = await cardQuery(db).where(inArray(users.id, ids));
      return new Map(rows.map((row) => [row.id, row]));
    },
    async card(id: string): Promise<UserCard | null> {
      const [row] = await cardQuery(db).where(eq(users.id, id));
      return row ?? null;
    },
    async byHandle(handle: string): Promise<UserCard | null> {
      const [row] = await cardQuery(db).where(eq(users.handle, handle));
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

/** 本人名片信息：显示名、头像、已绑定的登录方式 */
export function createAccountCard(db: Db) {
  return {
    async details(userId: string) {
      const [row] = await db.select().from(users).where(eq(users.id, userId));
      return row ?? null;
    },
    async providers(userId: string): Promise<string[]> {
      const rows = await db
        .select({ provider: identities.provider })
        .from(identities)
        .where(eq(identities.userId, userId));
      return [...new Set(rows.map((row) => row.provider))];
    },
    async rename(userId: string, displayName: string) {
      await db.update(users).set({ displayName }).where(eq(users.id, userId));
    },
    async saveAvatar(userId: string, contentType: string, bytes: Uint8Array, updatedAt: Date) {
      await db
        .insert(userAvatars)
        .values({ userId, contentType, bytes, updatedAt })
        .onConflictDoUpdate({
          target: userAvatars.userId,
          set: { contentType, bytes, updatedAt },
        });
    },
    async removeAvatar(userId: string) {
      await db.delete(userAvatars).where(eq(userAvatars.userId, userId));
    },
    async avatar(userId: string) {
      const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, userId));
      return row ?? null;
    },
  };
}

/** 注销的账号才返回 true：各模块删数据前都要先确认这一点 */
export async function isDeleting(db: Pick<Db, "select">, userId: string): Promise<boolean> {
  const [row] = await db.select({ status: users.status }).from(users).where(eq(users.id, userId));
  return row?.status === "deleting";
}

/**
 * 清掉账号里能认出人的信息。users 行保留（主办过的活动还指着它），同意记录作为
 * 法律证明保留（08 第 285 行）。
 */
export async function eraseIdentity(db: Pick<Db, "delete" | "update">, userId: string) {
  await db.delete(identities).where(eq(identities.userId, userId));
  await db.delete(identitySessions).where(eq(identitySessions.userId, userId));
  await db.delete(handleRedirects).where(eq(handleRedirects.userId, userId));
  await db.delete(userAvatars).where(eq(userAvatars.userId, userId));
  await db
    .update(users)
    .set({ displayName: "已注销用户", handle: null, ageBand: "unknown" })
    .where(eq(users.id, userId));
}

type IdentityApi = InternalApi<typeof IDENTITY_INTERNAL>;

function verifiedChannels(db: Db, hashKey?: string): Pick<IdentityApi, "digest" | "verified"> {
  return {
    async digest({ phones, emails }) {
      if (!hashKey) throw new AppError("internal", "账号服务没有配置 IDENTITY_HASH_KEY");
      return {
        phones: phones.map((value) => {
          const phone = normalizePhone(value);
          return phone && identifierDigest(hashKey, "phone", phone);
        }),
        emails: emails.map((value) => {
          const email = value.trim().toLowerCase();
          return /^[^@\s]+@[^@\s]+$/.test(email) ? identifierDigest(hashKey, "email", email) : null;
        }),
      };
    },
    async verified({ user_id }) {
      const rows = await db
        .select({ provider: identities.provider, subject: identities.subject })
        .from(identities)
        .where(and(eq(identities.userId, user_id), isNotNull(identities.verifiedAt)));
      const of = (provider: string) =>
        rows.filter((row) => row.provider === provider).map((row) => row.subject);
      return { phones: of("phone"), emails: of("email") };
    },
  };
}

function accountDetails(db: Db): Pick<IdentityApi, "account" | "rename"> {
  return {
    async account({ user_id }) {
      const account = createAccountCard(db);
      const row = await account.details(user_id);
      if (!row) return { account: null };
      return {
        account: {
          id: row.id,
          displayName: row.displayName,
          handle: row.handle,
          ageBand: row.ageBand,
          status: row.status,
          createdAt: row.createdAt,
          providers: await account.providers(user_id),
          avatarUpdatedAt: (await account.avatar(user_id))?.updatedAt ?? null,
        },
      };
    },
    async rename({ user_id, display_name }) {
      await createAccountCard(db).rename(user_id, display_name);
      return {};
    },
  };
}

function accountAvatars(db: Db): Pick<IdentityApi, "avatar" | "saveAvatar" | "removeAvatar"> {
  return {
    async avatar({ user_id }) {
      const row = await createAccountCard(db).avatar(user_id);
      return {
        avatar: row && {
          content_type: row.contentType,
          base64: Buffer.from(row.bytes).toString("base64"),
          updated_at: row.updatedAt,
        },
      };
    },
    async saveAvatar({ user_id, content_type, base64, updated_at }) {
      const bytes = Buffer.from(base64, "base64");
      await createAccountCard(db).saveAvatar(user_id, content_type, bytes, updated_at);
      return {};
    },
    async removeAvatar({ user_id }) {
      await createAccountCard(db).removeAvatar(user_id);
      return {};
    },
  };
}

/** identity 的内部接口。`session` 由持有会话的进程提供 */
export function createIdentityApi(
  db: Db,
  session: (request: Request) => Promise<string | null> = async () => null,
  /** IDENTITY_HASH_KEY；不给就不能换摘要 */
  hashKey?: string,
): InternalApi<typeof IDENTITY_INTERNAL> {
  const reader = createIdentityReader(db);
  return {
    async authenticate({ cookie }) {
      const request = new Request("http://internal/", { headers: { Cookie: cookie } });
      return { user_id: await session(request) };
    },
    cards: async ({ ids }) => ({ cards: [...(await reader.cards(ids)).values()] }),
    ...verifiedChannels(db, hashKey),
    isDeleting: async ({ user_id }) => ({ deleting: await isDeleting(db, user_id) }),
    matchConsented: async ({ ids }) => ({ ids: [...(await reader.matchConsented(ids))] }),
    byHandle: async ({ handle }) => ({ card: await reader.byHandle(handle) }),
    async defaultMatchConsent({ user_id, at }) {
      await createIdentityWriter(db).recordDefaultMatchConsent(user_id, at);
      return {};
    },
    ...accountDetails(db),
    ...accountAvatars(db),
  };
}
