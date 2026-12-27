import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { REGISTRATION_VERSIONS } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createIdentityApi } from "../src/account/public";
import { createAccountService } from "../src/account/service";
import { createIdentityModule } from "../src/auth";
import { createAuthStore } from "../src/auth/store";
import { users } from "../src/db";

const origin = "https://local.test";
const versions = { ...REGISTRATION_VERSIONS, match: "match-test-1" };
const initial = new Date("2027-01-04T00:00:00Z");
const later = new Date("2027-01-05T00:00:00Z");
let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let identity: ReturnType<typeof createIdentityApi>;
let accounts: ReturnType<typeof createAccountService>;

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
  identity = createIdentityApi(db);
  accounts = createAccountService(db, versions, () => later);
}, 60_000);

afterAll(async () => storage?.pg.close());

async function person() {
  const id = randomUUID();
  await db.insert(users).values({ id, displayName: "折页工坊来宾" });
  return id;
}

const publish = (user_id: string, at = initial) => identity.defaultMatchConsent({ user_id, at });
const disable = (id: string) => accounts.matchConsent(id, false, "");
const enable = (id: string) => accounts.matchConsent(id, true, versions.match);
const history = async (id: string) =>
  (await accounts.consents(id)).filter((row) => row.purpose === "match");
const allowed = async (id: string) =>
  (await identity.matchConsented({ ids: [id] })).ids.includes(id);

async function changes(id: string) {
  return db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.topic, "consent.changed"), eq(outbox.key, id)));
}

async function accountRequest(id: string) {
  const { register } = createIdentityModule(
    db,
    {
      issuer: new URL("https://issuer.invalid/oidc"),
      callback: new URL("/api/auth/callback", origin),
      clientId: "local",
      clientSecret: randomUUID(),
      identityKey: randomUUID(),
      activateWechat: false,
      wechatTargets: { mp: "", open: "" },
      secure: true,
      versions,
    },
    undefined,
    () => later,
  );
  const { app } = createApp([register]);
  const token = await createAuthStore(db, () => later).issueSession(id, 60_000);
  const headers = {
    Cookie: "jiaoji_session=" + token,
    Origin: origin,
    "Content-Type": "application/json",
  };
  return (body?: unknown) =>
    app.request(origin + "/api/account/consents" + (body ? "/match" : ""), {
      method: body ? "PATCH" : "GET",
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
}

it("首次发布前从本人接口明确关闭，读回已关闭，重复关闭与重发都不替本人开启", async () => {
  const id = await person();
  const request = await accountRequest(id);
  expect((await request({ granted: false })).status).toBe(204);
  const read = await request();
  expect(read.status).toBe(200);
  expect(await read.json()).toMatchObject({
    consents: [
      {
        purpose: "match",
        policyVersion: versions.match,
        revokedAt: later.toISOString(),
      },
    ],
  });
  expect((await request({ granted: false })).status).toBe(204);
  await publish(id);
  await publish(id, later);
  expect(await allowed(id)).toBe(false);
  expect(await history(id)).toMatchObject([{ grantedAt: later, revokedAt: later }]);
  expect(await changes(id)).toEqual([
    {
      payload: {
        purpose: "match",
        user_id: id,
        granted: false,
        policy_version: versions.match,
      },
    },
  ]);
});

it("没有选择才随首次发布默认开启，重发保留原时间，关闭后重发始终关闭", async () => {
  const id = await person();
  expect(await allowed(id)).toBe(false);
  await publish(id);
  await publish(id, later);
  expect(await allowed(id)).toBe(true);
  expect(await history(id)).toMatchObject([
    {
      policyVersion: "default-on-publish",
      grantedAt: initial,
      revokedAt: null,
    },
  ]);
  await disable(id);
  await publish(id);
  await disable(id);
  expect(await allowed(id)).toBe(false);
  expect(await history(id)).toMatchObject([{ grantedAt: initial, revokedAt: later }]);
  expect(await changes(id)).toMatchObject([
    { payload: { granted: false, policy_version: "default-on-publish" } },
  ]);
});

it("本人可按当前版本主动重开，旧版失败保留关闭记录，同一选择不会重复通知", async () => {
  const id = await person();
  await disable(id);
  await expect(accounts.matchConsent(id, true, "stale")).rejects.toMatchObject({
    code: "validation_failed",
  });
  await publish(id);
  expect(await allowed(id)).toBe(false);
  await enable(id);
  await enable(id);
  await publish(id, later);
  expect(await allowed(id)).toBe(true);
  expect(await history(id)).toMatchObject([{ policyVersion: versions.match, revokedAt: null }]);
  expect(await changes(id)).toHaveLength(2);
  await disable(id);
  await disable(id);
  await publish(id);
  expect(await allowed(id)).toBe(false);
  expect(await changes(id)).toHaveLength(3);
});

it("同一人并发首发只留一条默认授权", async () => {
  const id = await person();
  await Promise.all([publish(id), publish(id.toUpperCase()), publish(id)]);
  expect(await allowed(id)).toBe(true);
  expect(await history(id)).toHaveLength(1);
});

it.each([true, false])("发布和明确关闭并发时，主动选择优先，先提交关闭请求 %s", async (first) => {
  const id = await person();
  const order = first ? [disable, publish] : [publish, disable];
  await Promise.all(order.map((fn) => fn(id)));
  await publish(id);
  expect(await allowed(id)).toBe(false);
  expect(await history(id)).toHaveLength(1);
  expect(await changes(id)).toMatchObject([{ payload: { granted: false } }]);
});

it("重发与主动开启并发时只有当前版本有效，不影响其他人", async () => {
  const id = await person();
  const other = await person();
  await disable(other);
  await Promise.all([publish(id), enable(id), enable(id), publish(other)]);
  const active = (await history(id)).filter((row) => !row.revokedAt);
  expect(active).toMatchObject([{ policyVersion: versions.match }]);
  expect(await changes(id)).toMatchObject([{ payload: { granted: true } }]);
  expect(await allowed(other)).toBe(false);
});

it("已发起注销后到达的发布回调不能新增推荐授权", async () => {
  const id = await person();
  await accounts.requestDeletion(id);
  await publish(id);
  expect(await history(id)).toEqual([]);
  expect(await allowed(id)).toBe(false);
});

it("旧版撤回保留原记录，重试关闭和发布不替本人开启新版", async () => {
  const id = await person();
  const old = { ...versions, match: "previous" };
  const prior = createAccountService(db, old, () => initial);
  await prior.matchConsent(id, true, old.match);
  await prior.matchConsent(id, false, "");
  const before = await history(id);
  await disable(id);
  await publish(id, later);
  expect(await allowed(id)).toBe(false);
  expect(await history(id)).toEqual(before);
  expect(await changes(id)).toHaveLength(2);
  await enable(id);
  const rows = await history(id);
  expect(rows.filter((row) => row.revokedAt)).toEqual(before);
  expect(rows.filter((row) => !row.revokedAt)).toMatchObject([{ policyVersion: versions.match }]);
});
