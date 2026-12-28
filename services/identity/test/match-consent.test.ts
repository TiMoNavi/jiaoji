import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { IDENTITY_INTERNAL, REGISTRATION_VERSIONS } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createIdentityApi } from "../src/account/public";
import { createAccountService } from "../src/account/service";
import { createIdentityModule } from "../src/auth";
import { createAuthStore } from "../src/auth/store";
import { consents, users } from "../src/db";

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

it.each([true, false])(
  "推荐授权 %s 只接受预览本人，错号和无效编号均不产生授权事件",
  async (granted) => {
    const current = await person();
    const previous = await person();
    if (!granted) await enable(current);
    const request = await accountRequest(current);
    const body = { granted, policy_version: versions.match };
    const before = await history(current);
    const events = await changes(current);
    expect(await (await request()).json()).toMatchObject({ owner_id: current });
    for (const owner_id of [previous, null, "", "bad", 42, {}]) {
      const response = await request({ ...body, owner_id });
      expect(response.status).toBe(owner_id === previous ? 409 : 422);
      expect(await response.text()).toContain("重新打开");
    }
    expect(await history(current)).toEqual(before);
    expect(await allowed(current)).toBe(!granted);
    expect(await changes(current)).toEqual(events);
    expect(await history(previous)).toEqual([]);
    expect(await changes(previous)).toEqual([]);
    expect((await request({ ...body, owner_id: current })).status).toBe(204);
    expect(await allowed(current)).toBe(granted);
    expect(await changes(current)).toHaveLength(events.length + 1);
  },
);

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

async function revision(id: string) {
  const result = await identity.matchConsented({ ids: [id, id.toUpperCase()] });
  expect(result.ids).toEqual([id]);
  expect(result.revisions?.[id]).toMatch(/^[0-9a-f]{64}$/);
  expect(Object.keys(result.revisions!)).toEqual([id]);
  return result.revisions![id]!;
}

it("同一毫秒内关闭再开也区分授权，重复开启和重发不改变标记", async () => {
  const id = await person();
  await enable(id);
  const first = await revision(id);
  await enable(id);
  await publish(id);
  expect(await revision(id)).toBe(first);
  await disable(id);
  expect(await identity.matchConsented({ ids: [id] })).toEqual({ ids: [], revisions: {} });
  await Promise.all([enable(id), enable(id)]);
  const second = await revision(id);
  expect(second).not.toBe(first);
  await disable(id);
  await enable(id);
  const latest = await revision(id);
  expect(new Set([first, second, latest]).size).toBe(3);
  expect(await history(id)).toHaveLength(1);
  expect(await changes(id)).toHaveLength(5);
});

it("系统时间回拨也不能复用早先的同版授权，撤销时间不得早于该次开启", async () => {
  const id = await person();
  const earlier = createAccountService(db, versions, () => initial);
  await earlier.matchConsent(id, true, versions.match);
  const first = await revision(id);
  await disable(id);
  await enable(id);
  const next = await revision(id);
  await earlier.matchConsent(id, false, "");
  const [revoked] = await history(id);
  expect(revoked!.revokedAt!.getTime()).toBeGreaterThanOrEqual(revoked!.grantedAt.getTime());
  await earlier.matchConsent(id, true, versions.match);
  expect(new Set([first, next, await revision(id)]).size).toBe(3);
});

it("批量授权标记限本次、本人且稳定，关掉、未选择和未请求的人不出现在标记中", async () => {
  const a = await person(),
    b = await person(),
    c = await person(),
    d = await person();
  await publish(a);
  await publish(b);
  await disable(c);
  const read = async () => identity.matchConsented({ ids: [b, a, c, d, b] });
  const current = await read();
  expect(current.ids.sort()).toEqual([a, b].sort());
  expect(current.revisions).toEqual({ [a]: await revision(a), [b]: await revision(b) });
  expect(current.revisions![a]).not.toEqual(current.revisions![b]);
  await publish(a, later);
  expect((await read()).revisions).toEqual(current.revisions);
  await disable(a);
  expect(await read()).toEqual({ ids: [b], revisions: { [b]: current.revisions![b] } });
  await enable(a);
  expect((await read()).revisions?.[a]).not.toBe(current.revisions![a]);
  expect(await identity.matchConsented({ ids: [] })).toEqual({ ids: [], revisions: {} });
  expect(JSON.stringify(current)).not.toMatch(/default-on-publish|granted|2027-01-04T/);
});

it("旧替身允许只给编号，新标记必须对应 UUID 并为 64 位小写十六进制", () => {
  const id = randomUUID();
  const { output } = IDENTITY_INTERNAL.matchConsented;
  expect(output.parse({ ids: [id] })).toEqual({ ids: [id] });
  const digest = "a".repeat(64);
  const result = { ids: [id], revisions: { [id]: digest } };
  expect(output.parse(result)).toEqual(result);
  for (const revisions of [
    { [id]: digest.toUpperCase() },
    { [id]: digest.slice(1) },
    { old: digest },
  ]) {
    expect(output.safeParse({ ids: [id], revisions }).success).toBe(false);
  }
});

it("旧数据中多条有效协议合为一个稳定版本，全部撤销后重开不能沿用任一旧标记", async () => {
  const id = await person();
  await enable(id);
  const first = await revision(id);
  await db
    .insert(consents)
    .values({ userId: id, purpose: "match", policyVersion: "legacy", grantedAt: initial });
  const combined = await revision(id);
  expect(combined).not.toBe(first);
  expect(await revision(id)).toEqual(combined);
  await disable(id);
  expect(await allowed(id)).toBe(false);
  await enable(id);
  expect(new Set([first, combined, await revision(id)]).size).toBe(3);
});
