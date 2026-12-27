import { createHash } from "node:crypto";
import { AppError } from "@jiaoji/server";
import { identifierDigest, normalizePhone } from "../auth/logto";
import { lockedAccount } from "./locking";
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
import { and, eq, inArray, isNull, isNotNull, sql } from "drizzle-orm";

function cardQuery(db: Pick<Db, "select">) {
  return db
    .select({
      id: users.id,
      displayName: users.displayName,
      handle: users.handle,
      status: users.status,
      avatarUpdatedAt: userAvatars.updatedAt,
    })
    .from(users)
    .leftJoin(userAvatars, eq(userAvatars.userId, users.id));
}

async function activeRevisions(db: Pick<Db, "select">, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db
    .select({
      userId: consents.userId,
      version: consents.policyVersion,
      at: consents.grantedAt,
    })
    .from(consents)
    .where(
      and(inArray(consents.userId, ids), eq(consents.purpose, "match"), isNull(consents.revokedAt)),
    );
  // 兼容旧数据并存多个协议版本的情况，查询顺序不应改变修订标记。
  const grants = new Map<string, string[]>();
  for (const { userId, version, at } of rows) {
    const active = grants.get(userId) ?? [];
    active.push(JSON.stringify([version, at.getTime()]));
    grants.set(userId, active);
  }
  const revisions = new Map<string, string>();
  for (const [id, records] of grants) {
    const material = JSON.stringify([id, records.sort()]);
    revisions.set(id, createHash("sha256").update(material).digest("hex"));
  }
  return revisions;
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
      return new Set((await activeRevisions(db, ids)).keys());
    },
  };
}

/** lockAccount 由调用者传入事务。默认推荐授权自身开启事务，允许发布回调重试。 */
export function createIdentityWriter(db: Pick<Db, "select" | "transaction">) {
  return {
    /** 锁住账号行，让同一个人的并发配额检查排队；返回账号状态 */
    async lockAccount(id: string): Promise<{ status: string } | null> {
      const account = await lockedAccount(db, id);
      return account ? { status: account.status } : null;
    },
    /** 发布时只为未做过选择、仍可使用的账号写一次默认授权。 */
    async recordDefaultMatchConsent(userId: string, at: Date): Promise<void> {
      await db.transaction(async (tx) => {
        const account = await lockedAccount(tx, userId);
        if (account?.status !== "active") return;
        const [recorded] = await tx
          .select({ purpose: consents.purpose })
          .from(consents)
          .where(and(eq(consents.userId, account.id), eq(consents.purpose, "match")))
          .limit(1);
        if (recorded) return;
        await tx.insert(consents).values({
          userId: account.id,
          purpose: "match",
          policyVersion: "default-on-publish",
          grantedAt: at,
        });
      });
    },
  };
}

async function saveAvatar(
  db: Db,
  userId: string,
  contentType: string,
  bytes: Uint8Array,
  updatedAt: Date,
  materialId?: string,
) {
  // 直接上传时也要明确写 null，避免沿用上一张访谈照片的来源。
  const values = { contentType, bytes, updatedAt, materialId: materialId ?? null };
  await db
    .insert(userAvatars)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: userAvatars.userId,
      set: values,
    });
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
    saveAvatar: saveAvatar.bind(null, db),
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
export async function eraseIdentity(db: Pick<Db, "delete" | "execute">, userId: string) {
  await db.delete(identities).where(eq(identities.userId, userId));
  await db.delete(identitySessions).where(eq(identitySessions.userId, userId));
  await db.delete(handleRedirects).where(eq(handleRedirects.userId, userId));
  await db.delete(userAvatars).where(eq(userAvatars.userId, userId));
  // 注册旧值不再映射到业务模型，注销时仍和账号资料一并清空。
  await db.execute(sql`
    UPDATE ${users}
    SET display_name = '已注销用户', handle = NULL, retired_registration_value = NULL
    WHERE ${users.id} = ${userId}
  `);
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
          ...(row.materialId ? { material_id: row.materialId } : {}),
        },
      };
    },
    async saveAvatar({ user_id, content_type, base64, updated_at, material_id }) {
      const bytes = Buffer.from(base64, "base64");
      await createAccountCard(db).saveAvatar(user_id, content_type, bytes, updated_at, material_id);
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
    async matchConsented({ ids }) {
      const revisions = await activeRevisions(db, ids);
      return { ids: [...revisions.keys()], revisions: Object.fromEntries(revisions) };
    },
    byHandle: async ({ handle }) => ({ card: await reader.byHandle(handle) }),
    async defaultMatchConsent({ user_id, at }) {
      await createIdentityWriter(db).recordDefaultMatchConsent(user_id, at);
      return {};
    },
    ...accountDetails(db),
    ...accountAvatars(db),
  };
}
