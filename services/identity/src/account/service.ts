import { randomInt } from "node:crypto";
import { consents, handleRedirects, identities, identitySessions, users } from "../db";
import { outbox } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { Handle, outboxMessage } from "@jiaoji/schema";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { pinyin } from "pinyin-pro";
import { AppError } from "@jiaoji/server";

export const day = 86_400_000;
export type Identity = { provider: string; subject: string; unionId?: string };
export type PolicyVersions = { privacy: string; terms: string; match: string };
export type Onboarding = {
  displayName: string;
  birthYear?: number;
  privacyVersion: string;
  termsVersion: string;
};
export type Account = typeof users.$inferSelect;
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const presentAccount = (account: Account) => ({
  id: account.id,
  handle: account.handle,
  display_name: account.displayName,
  age_band: account.ageBand,
  status: account.status,
  created_at: account.createdAt,
});

export function ageBand(birthYear: number, now: Date) {
  const year = Number(
    new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Shanghai" }).format(now),
  );
  const age = year - birthYear;
  if (!Number.isInteger(birthYear) || age < 0 || age > 125) {
    throw new AppError("validation_failed", "请输入有效的出生年份");
  }
  return age < 14 ? "under14" : age < 18 ? "14to17" : "adult";
}

async function lock(tx: Transaction, keys: string[]) {
  for (const key of [...new Set(keys)].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
  }
}

function accountMatches(claims: Identity[]) {
  return or(
    ...claims.flatMap(({ provider, subject, unionId }) => [
      and(eq(identities.provider, provider), eq(identities.subject, subject)),
      unionId ? eq(identities.unionId, unionId) : undefined,
    ]),
  );
}

async function matchedAccount(tx: Db | Transaction, claims: Identity[]) {
  const records = await tx
    .selectDistinct({ account: users })
    .from(identities)
    .innerJoin(users, eq(users.id, identities.userId))
    .where(accountMatches(claims));
  if (records.length > 1) {
    throw new AppError("conflict", "登录标识关联到多个账号，请联系支持");
  }
  const account = records[0]?.account;
  if (account && account.status !== "active") throw new AppError("forbidden", "账号当前不可用");
  return account;
}

async function bindIdentities(tx: Transaction, account: Account, claims: Identity[], now: Date) {
  for (const claim of claims) {
    await tx
      .insert(identities)
      .values({ ...claim, userId: account.id, verifiedAt: now })
      .onConflictDoUpdate({
        target: [identities.provider, identities.subject],
        set: {
          verifiedAt: now,
          ...(claim.unionId ? { unionId: claim.unionId } : {}),
        },
        setWhere: eq(identities.userId, account.id),
      });
  }
}

function identityKeys(claims: Identity[]) {
  return claims.flatMap(({ provider, subject, unionId }) => [
    `identity:${provider}:${subject}`,
    ...(unionId ? [`identity:union:${unionId}`] : []),
  ]);
}

const suffixAlphabet = "23456789abcdefghjkmnpqrstuvwxyz";
function automaticHandle(name: string) {
  const stem = pinyin(name.normalize("NFKD"), { toneType: "none", nonZh: "consecutive" })
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 19)
    .replace(/-+$/g, "");
  const suffix = Array.from(
    { length: 4 },
    () => suffixAlphabet[randomInt(suffixAlphabet.length)],
  ).join("");
  return `${stem || "user"}-${suffix}`;
}

async function handleTaken(tx: Transaction, handle: string, now: Date) {
  const [existing] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.handle, handle))
    .limit(1);
  const [redirect] = await tx
    .select({ id: handleRedirects.userId })
    .from(handleRedirects)
    .where(and(eq(handleRedirects.handle, handle), gt(handleRedirects.expiresAt, now)));
  return existing ?? redirect;
}

async function activeAccountForUpdate(tx: Transaction, userId: string) {
  const [account] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
  if (!account || account.status !== "active") throw new AppError("unauthorized", "请重新登录");
  return account;
}

async function newHandle(tx: Transaction, input: Onboarding, now: Date) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const handle = automaticHandle(input.displayName);
    if (!Handle.safeParse(handle).success) continue;
    await lock(tx, [`handle:${handle}`]);
    if (await handleTaken(tx, handle, now)) continue;
    return handle;
  }
  throw new AppError("unavailable", "未能分配主页地址，请重试");
}

async function recordPolicies(
  tx: Transaction,
  account: Account,
  versions: PolicyVersions,
  now: Date,
) {
  await tx.insert(consents).values([
    { userId: account.id, purpose: "terms", policyVersion: versions.terms, grantedAt: now },
    {
      userId: account.id,
      purpose: "privacy",
      policyVersion: versions.privacy,
      grantedAt: now,
    },
  ]);
}

function accountAccess(db: Db, versions: PolicyVersions, clock: () => Date) {
  return {
    async signIn(claims: Identity[]) {
      return db.transaction(async (tx) => {
        await lock(tx, identityKeys(claims));
        const account = await matchedAccount(tx, claims);
        if (account) await bindIdentities(tx, account, claims, clock());
        return account;
      });
    },
    async onboard(claims: Identity[], input: Onboarding) {
      const now = clock();
      const band = input.birthYear === undefined ? "unknown" : ageBand(input.birthYear, now);
      if (versions.privacy !== input.privacyVersion || versions.terms !== input.termsVersion) {
        throw new AppError("validation_failed", "请阅读并同意当前版本的隐私政策和服务条款");
      }
      return db.transaction(async (tx) => {
        await lock(tx, identityKeys(claims));
        const existing = await matchedAccount(tx, claims);
        if (existing) {
          await bindIdentities(tx, existing, claims, now);
          return existing;
        }
        const handle = await newHandle(tx, input, now);
        const [account] = await tx
          .insert(users)
          .values({ handle, displayName: input.displayName, ageBand: band })
          .returning();
        if (!account) throw new AppError("internal", "未能创建账号");
        await bindIdentities(tx, account, claims, now);
        await recordPolicies(tx, account, versions, now);
        return account;
      });
    },
  };
}

async function replaceHandle(tx: Transaction, userId: string, handle: string, now: Date) {
  const account = await activeAccountForUpdate(tx, userId);
  if (account.handle === handle) return account;
  const canChangeAt =
    account.handleChangedAt && new Date(account.handleChangedAt.getTime() + 30 * day);
  if (canChangeAt && canChangeAt > now) {
    throw new AppError("conflict", "每 30 天可修改一次主页地址", {
      can_change_at: canChangeAt,
    });
  }
  await lock(tx, [`handle:${handle}`, ...(account.handle ? [`handle:${account.handle}`] : [])]);
  if (await handleTaken(tx, handle, now)) throw new AppError("conflict", "该主页地址已被占用");
  await tx.delete(handleRedirects).where(eq(handleRedirects.handle, handle));
  if (account.handle) {
    await tx.insert(handleRedirects).values({
      handle: account.handle,
      userId,
      expiresAt: new Date(now.getTime() + 90 * day),
    });
  }
  const [updated] = await tx
    .update(users)
    .set({ handle, handleChangedAt: now })
    .where(eq(users.id, userId))
    .returning();
  return updated!;
}

function handles(db: Db, clock: () => Date) {
  return {
    async rename(userId: string, handle: string) {
      const parsed = Handle.safeParse(handle);
      if (!parsed.success)
        throw new AppError("validation_failed", parsed.error.issues[0]?.message ?? "地址无效");
      const now = clock();
      return db.transaction(async (tx) => replaceHandle(tx, userId, handle, now));
    },
    async lookupHandle(handle: string) {
      if (!Handle.safeParse(handle).success) return null;
      const [row] = await db
        .select({ current: users.handle, old: handleRedirects.handle })
        .from(users)
        .leftJoin(
          handleRedirects,
          and(
            eq(handleRedirects.userId, users.id),
            eq(handleRedirects.handle, handle),
            gt(handleRedirects.expiresAt, clock()),
          ),
        )
        .where(
          and(
            eq(users.status, "active"),
            or(eq(users.handle, handle), eq(handleRedirects.handle, handle)),
          ),
        )
        .limit(1);
      return row?.current ? { handle: row.current, redirect: row.old !== null } : null;
    },
  };
}

function activeMatchConsent(userId: string) {
  return and(
    eq(consents.userId, userId),
    eq(consents.purpose, "match"),
    isNull(consents.revokedAt),
  );
}

async function grantMatch(tx: Transaction, userId: string, version: string, now: Date) {
  await tx
    .insert(consents)
    .values({
      userId,
      purpose: "match",
      policyVersion: version,
      grantedAt: now,
    })
    .onConflictDoUpdate({
      target: [consents.userId, consents.purpose, consents.policyVersion],
      set: { grantedAt: now, revokedAt: null },
    });
}

function matchPermissions(db: Db, versions: PolicyVersions, clock: () => Date) {
  return {
    async matchConsent(userId: string, granted: boolean, version: string) {
      const now = clock();
      if (granted && version !== versions.match)
        throw new AppError("validation_failed", "授权版本已更新");
      return db.transaction(async (tx) => {
        await activeAccountForUpdate(tx, userId);
        const active = await tx
          .select({ version: consents.policyVersion })
          .from(consents)
          .where(activeMatchConsent(userId));
        if (granted && active.some((item) => item.version === version)) return;
        if (!granted && active.length === 0) return;
        await tx.update(consents).set({ revokedAt: now }).where(activeMatchConsent(userId));
        if (granted) await grantMatch(tx, userId, version, now);
        const affectedVersions = granted ? [version] : active.map((item) => item.version);
        await tx.insert(outbox).values(
          affectedVersions.map((policyVersion) =>
            outboxMessage("consent.changed", userId, {
              user_id: userId,
              purpose: "match",
              granted,
              policy_version: policyVersion,
            }),
          ),
        );
      });
    },
  };
}

export function createAccountService(db: Db, versions: PolicyVersions, clock = () => new Date()) {
  return {
    versions,
    ...accountAccess(db, versions, clock),
    ...handles(db, clock),
    consents(userId: string) {
      return db.select().from(consents).where(eq(consents.userId, userId));
    },
    ...matchPermissions(db, versions, clock),
    async exportAccount(account: Account) {
      const channels = await db
        .select({ provider: identities.provider, verified_at: identities.verifiedAt })
        .from(identities)
        .where(eq(identities.userId, account.id));
      return {
        account: presentAccount(account),
        identities: channels,
        consents: await this.consents(account.id),
      };
    },
    async requestDeletion(userId: string) {
      await db.transaction(async (tx) => {
        const [account] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
        if (!account || account.status === "deleting") return;
        await tx.update(users).set({ status: "deleting" }).where(eq(users.id, userId));
        await tx.delete(identitySessions).where(eq(identitySessions.userId, userId));
        await tx.insert(outbox).values(
          outboxMessage("account.deletion_requested", userId, {
            user_id: userId,
            requested_at: clock().toISOString(),
          }),
        );
      });
    },
  };
}
