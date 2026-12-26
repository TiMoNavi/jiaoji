import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { REGISTRATION_VERSIONS } from "@jiaoji/schema";
import { createIdentityApi, eraseIdentity } from "../src/account/public";
import { createAccountService } from "../src/account/service";
import { registrationVersions } from "../src/auth/versions";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
  await upgradeExistingAccount();
}, 60_000);
afterAll(async () => storage?.pg.close());

const oldId = randomUUID();
const legacy = "14to17";
const current = {
  terms: "terms-2026-12-27-test-1",
  privacy: "privacy-2026-12-27-test-1",
};

it("新注册用当前试用协议，保留自行配置的版本", () => {
  expect(REGISTRATION_VERSIONS).toEqual(current);
  expect(registrationVersions({})).toEqual(current);
  expect(
    registrationVersions({ TERMS_POLICY_VERSION: "dev-1", PRIVACY_POLICY_VERSION: "dev-1" }),
  ).toEqual(current);
  expect(
    registrationVersions({
      TERMS_POLICY_VERSION: "terms-2026-12-15-test-1",
      PRIVACY_POLICY_VERSION: "privacy-2026-12-15-test-1",
    }),
  ).toEqual(current);
  expect(registrationVersions({ TERMS_POLICY_VERSION: "custom" })).toEqual({
    ...current,
    terms: "custom",
  });
});

async function upgradeExistingAccount() {
  const { pg } = storage;
  // 只在这个独立的内存库复原上个版本的列约束，直接执行生产迁移。
  await pg.exec(`
    ALTER TABLE identity.users RENAME COLUMN retired_registration_value TO age_band;
    ALTER TABLE identity.users ALTER COLUMN age_band SET DEFAULT 'unknown',
      ALTER COLUMN age_band SET NOT NULL,
      ADD CONSTRAINT users_age_band_check CHECK (age_band IN ('under14','14to17','adult','unknown'));
  `);
  await pg.query(
    "INSERT INTO identity.users(id, display_name, age_band) VALUES ($1, '旧账号', $2)",
    [oldId, legacy],
  );
  await pg.query(
    `INSERT INTO identity.consents(user_id, purpose, policy_version, granted_at)
    VALUES ($1, 'terms', 'historical', now()), ($1, 'guardian', 'retired', now())`,
    [oldId],
  );
  const migration = new URL("../migrations/0001_retire_registration.sql", import.meta.url);
  await pg.exec(await readFile(migration, "utf8"));
}

async function storedValue(id: string) {
  const result = await storage.pg.query<{ value: string | null }>(
    "SELECT retired_registration_value AS value FROM identity.users WHERE id = $1",
    [id],
  );
  return result.rows[0]?.value;
}

it("历史值留存但不投影，旧授权不重写，注销后清空", async () => {
  expect(await storedValue(oldId)).toBe(legacy);
  const identity = createIdentityApi(db);
  const card = await identity.cards({ ids: [oldId] });
  const account = await identity.account({ user_id: oldId });
  expect(card.cards[0]?.displayName).toBe("旧账号");
  expect(account.account?.displayName).toBe("旧账号");
  expect(JSON.stringify([card, account])).not.toMatch(/14to17|ageBand|retiredRegistration/);
  const accounts = createAccountService(db, { ...current, match: "v1" });
  expect(await accounts.consents(oldId)).toMatchObject([
    { purpose: "terms", policyVersion: "historical" },
  ]);
  const records = await storage.pg.query(
    "SELECT policy_version FROM identity.consents WHERE user_id = $1 ORDER BY policy_version",
    [oldId],
  );
  expect(records.rows).toEqual([{ policy_version: "historical" }, { policy_version: "retired" }]);
  await eraseIdentity(db, oldId);
  expect(await storedValue(oldId)).toBeNull();
});

it("新账号不写废弃列，注册只记录本次实际同意的协议", async () => {
  const accounts = createAccountService(db, { ...current, match: "v1" });
  const account = await accounts.onboard([{ provider: "logto", subject: "new" }], {
    displayName: "新账号",
    termsVersion: current.terms,
    privacyVersion: current.privacy,
  });
  expect(await storedValue(account.id)).toBeNull();
  expect(account).not.toHaveProperty("retiredRegistrationValue");
  const versions = (await accounts.consents(account.id)).map((row) => row.policyVersion);
  expect(versions.sort()).toEqual(Object.values(current).sort());
});
