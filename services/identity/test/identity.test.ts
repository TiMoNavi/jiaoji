import { createTestDb } from "@jiaoji/db/testing";
import { identities, users } from "@jiaoji/identity/db";
import { outbox } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REGISTRATION_VERSIONS } from "@jiaoji/schema";
import { createApp, registrationInvites } from "@jiaoji/server";
import { createIdentityModule } from "@jiaoji/identity/auth";
import { createAccountService, day } from "@jiaoji/identity/account/service";
import type { Identity } from "@jiaoji/identity/account/service";
import { verifiedIdentities } from "@jiaoji/identity/auth/logto";
import { createAuthStore } from "@jiaoji/identity/auth/store";

const origin = "https://jiaoji.test";
const settings = {
  issuer: new URL("https://logto.test/oidc"),
  callback: new URL("/api/auth/callback", origin),
  clientId: "test",
  clientSecret: "test",
  identityKey: "test-only-identity-hash-key-long-enough",
  secure: true,
  activateWechat: true,
  wechatTargets: { mp: "wechat", open: "wechat-web" },
  versions: { ...REGISTRATION_VERSIONS, match: "v1" },
};
let lastLoginHint: string | undefined;
const fakeLogin = {
  async start(returnTo: string, loginHint?: string) {
    lastLoginHint = loginHint;
    return {
      flow: { returnTo, state: "verified", nonce: "nonce", verifier: "verifier" },
      url: new URL("https://logto.test/oidc/auth"),
    };
  },
  async finish() {
    return verifiedIdentities(
      { sub: "test-phone", phone_number: "8613800012345", phone_number_verified: true },
      settings,
    );
  },
};

function cookie(response: Response, name: string) {
  return (
    response.headers
      .getSetCookie()
      .find((value) => value.startsWith(`${name}=`))
      ?.split(";")[0] ?? ""
  );
}

describe("身份与账号", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let now: Date;
  let identity: ReturnType<typeof createIdentityModule>;
  let app: ReturnType<typeof createApp>["app"];

  beforeAll(async () => {
    testDb = await createTestDb();
    now = new Date("2026-12-11T00:00:00Z");
    // Drizzle 的 PGlite 测试驱动与运行时共用 SQL 查询接口。
    const db = testDb.db as unknown as Db;
    identity = createIdentityModule(db, settings, fakeLogin, () => now);
    app = createApp([identity.register]).app;
  }, 60_000);

  afterAll(async () => testDb?.pg.close());

  async function login(returnTo = "/workspace") {
    const start = await app.request(
      `${origin}/api/auth/login?return_to=${encodeURIComponent(returnTo)}`,
    );
    expect(start.status).toBe(303);
    expect(start.headers.getSetCookie().join(" ")).toMatch(/HttpOnly; Secure; SameSite=Lax/i);
    const headers = { Cookie: cookie(start, "jiaoji_login") };
    return [
      await app.request(`${origin}/api/auth/callback?code=example`, { headers }),
      headers,
    ] as const;
  }

  async function registerWithNickname() {
    const [callback, callbackHeaders] = await login();
    expect(callback.headers.get("Location")).toBe("/api/auth/register");
    expect(
      (await app.request(`${origin}/api/auth/callback?code=example`, { headers: callbackHeaders }))
        .status,
    ).toBe(401);
    const registration = cookie(callback, "jiaoji_registration");
    const page = await app.request(`${origin}/api/auth/register`, {
      headers: { Cookie: registration },
    });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).not.toMatch(/birth_year|age_band/);
    expect(html).toContain(REGISTRATION_VERSIONS.terms);
    expect(html).toContain(REGISTRATION_VERSIONS.privacy);
    // no-referrer 会让浏览器提交表单时发 Origin: null
    expect(page.headers.get("Referrer-Policy")).toBe("strict-origin");
    const headers = { Cookie: registration, Origin: origin, "Content-Type": "application/json" };
    const form = {
      display_name: "张三",
      terms_version: REGISTRATION_VERSIONS.terms,
      privacy_version: REGISTRATION_VERSIONS.privacy,
    };
    const stale = await app.request(`${origin}/api/auth/register`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...form, terms_version: "obsolete" }),
    });
    expect(stale.status).toBe(422);
    const registered = await app.request(`${origin}/api/auth/register`, {
      method: "POST",
      headers,
      body: JSON.stringify(form),
    });
    expect(registered.status).toBe(201);
    return registered;
  }

  it("填写昵称、同意条款后完成注册，重复登录使用同一账号", async () => {
    const registered = await registerWithNickname();
    const user = (await registered.json()) as { id: string };
    expect(user).toMatchObject({
      handle: expect.stringMatching(/^zhang-san-[a-z0-9]{4}$/),
    });
    expect(user).not.toHaveProperty("birth_year");
    expect(user).not.toHaveProperty("age_band");
    const session = cookie(registered, "jiaoji_session");
    const me = await app.request(`${origin}/api/account/me`, { headers: { Cookie: session } });
    const account = await me.json();
    expect(account).toMatchObject({ id: user.id });
    expect(account).not.toHaveProperty("age_band");
    expect(await identity.authenticate(new Request(origin, { headers: { Cookie: session } }))).toBe(
      user.id,
    );
    const returnTo = "/start?code=BMDKJY";
    const [repeat] = await login(returnTo);
    expect(repeat.headers.get("Location")).toBe(returnTo);
    expect(
      await identity.authenticate(
        new Request(origin, { headers: { Cookie: cookie(repeat, "jiaoji_session") } }),
      ),
    ).toBe(user.id);
    const claims = await testDb.db.select().from(identities);
    expect(claims).toHaveLength(2);
    expect(claims.every((claim) => !claim.subject.includes("13800012345"))).toBe(true);
  });

  it("登录入口只把格式安全的账号提示交给身份服务", async () => {
    lastLoginHint = undefined;
    const response = await app.request(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ return_to: "/start", login_hint: "hello@example.com" }),
    });
    expect(response.status).toBe(303);
    expect(lastLoginHint).toBe("hello@example.com");

    await app.request(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ login_hint: "bad\nheader" }),
    });
    expect(lastLoginHint).toBeUndefined();
  });

  it("处理保留词、地址冲突、90 天跳转和 30 天改名限制", async () => {
    const accounts = createAccountService(testDb.db as unknown as Db, settings.versions, () => now);
    const account = await accounts.onboard([{ provider: "logto", subject: "handle-1" }], {
      displayName: "甲",

      termsVersion: REGISTRATION_VERSIONS.terms,
      privacyVersion: REGISTRATION_VERSIONS.privacy,
    });
    const second = await accounts.onboard([{ provider: "logto", subject: "handle-2" }], {
      displayName: "乙",

      termsVersion: REGISTRATION_VERSIONS.terms,
      privacyVersion: REGISTRATION_VERSIONS.privacy,
    });
    await expect(accounts.rename(account.id, "admin")).rejects.toMatchObject({
      code: "validation_failed",
    });
    await expect(accounts.rename(account.id, second.handle!)).rejects.toMatchObject({
      code: "conflict",
    });
    await accounts.rename(account.id, "first-name");
    await expect(accounts.rename(account.id, "next-name")).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(accounts.rename(second.id, account.handle!)).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await accounts.lookupHandle(account.handle!)).toEqual({
      handle: "first-name",
      redirect: true,
    });
    now = new Date(now.getTime() + 30 * day);
    await accounts.rename(account.id, "next-name");
    expect(await accounts.lookupHandle(account.handle!)).toEqual({
      handle: "next-name",
      redirect: true,
    });
    now = new Date(now.getTime() + 60 * day);
    expect(await accounts.lookupHandle(account.handle!)).toBeNull();
    await expect(accounts.rename(second.id, account.handle!)).resolves.toHaveProperty(
      "handle",
      account.handle,
    );
  });

  it("通过已验证手机号和微信 unionid 关联账号", async () => {
    const accounts = createAccountService(testDb.db as unknown as Db, settings.versions);
    const claims = verifiedIdentities(
      {
        sub: "wx-origin",
        phone_number: "8613800054321",
        phone_number_verified: true,
        identities: { wechat: { userId: "mp-id", details: { unionid: "union" } } },
      },
      settings,
    );
    const account = await accounts.onboard(claims, {
      displayName: "微信用户",

      termsVersion: REGISTRATION_VERSIONS.terms,
      privacyVersion: REGISTRATION_VERSIONS.privacy,
    });
    for (const matched of [
      verifiedIdentities(
        { sub: "second-phone", phone_number: "+8613800054321", phone_number_verified: true },
        settings,
      ),
      verifiedIdentities(
        {
          sub: "wx-web",
          identities: { "wechat-web": { userId: "open-id", details: { unionId: "union" } } },
        },
        settings,
      ),
    ]) {
      expect((await accounts.signIn(matched))?.id).toBe(account.id);
    }
    const unverified: Identity[] = verifiedIdentities(
      { sub: "unknown", phone_number: "8613800054321" },
      settings,
    );
    expect(await accounts.signIn(unverified)).toBeUndefined();
  });

  it("原子记录撤回推荐授权和注销事件，并撤销会话", async () => {
    const db = testDb.db as unknown as Db;
    const accounts = createAccountService(db, settings.versions, () => now);
    const store = createAuthStore(db, () => now);
    const account = await accounts.onboard([{ provider: "logto", subject: "consent-user" }], {
      displayName: "账号",

      termsVersion: REGISTRATION_VERSIONS.terms,
      privacyVersion: REGISTRATION_VERSIONS.privacy,
    });
    const token = await store.issueSession(account.id, 60_000);
    const headers = {
      Cookie: `jiaoji_session=${token}`,
      Origin: origin,
      "Content-Type": "application/json",
    };
    const consent = (granted: boolean, originValue = origin) =>
      app.request(`${origin}/api/account/consents/match`, {
        method: "PATCH",
        headers: { ...headers, Origin: originValue },
        body: JSON.stringify({ granted, policy_version: "v1" }),
      });
    expect((await consent(true, "https://other.test")).status).toBe(403);
    expect((await consent(true)).status).toBe(204);
    expect((await consent(false)).status).toBe(204);
    expect((await consent(false)).status).toBe(204);
    expect(
      (await app.request(`${origin}/api/account/me`, { method: "DELETE", headers })).status,
    ).toBe(202);
    expect(await store.session(token)).toBeNull();
    const events = (await testDb.db.select().from(outbox)).filter(
      (event) => event.key === account.id,
    );
    expect(events.map((event) => event.topic)).toEqual([
      "consent.changed",
      "consent.changed",
      "account.deletion_requested",
    ]);
    expect(events[1]?.payload).toMatchObject({ granted: false, purpose: "match" });
  });
});

describe("前端注册页与邀请码", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let app: ReturnType<typeof createApp>["app"];
  const joined: { userId: string; code: string }[] = [];
  let subject = 0;

  beforeAll(async () => {
    testDb = await createTestDb();
    const db = testDb.db as unknown as Db;
    const login = {
      ...fakeLogin,
      async finish() {
        subject += 1;
        return verifiedIdentities(
          {
            sub: `invite-${subject}`,
            phone_number: `86138000${String(subject).padStart(5, "0")}`,
            phone_number_verified: true,
          },
          settings,
        );
      },
    };
    const identity = createIdentityModule(db, { ...settings, registerPage: "/register" }, login);
    const entry = registrationInvites(async (userId, code) => {
      if (code === "FULL88") {
        const { AppError } = await import("@jiaoji/server");
        throw new AppError("conflict", "名额已满");
      }
      joined.push({ userId, code });
      return { state: "active" };
    });
    app = createApp([entry, identity.register]).app;
  }, 60_000);

  afterAll(async () => testDb?.pg.close());

  async function pendingRegistration(returnTo: string) {
    const start = await app.request(
      `${origin}/api/auth/login?return_to=${encodeURIComponent(returnTo)}`,
    );
    const callback = await app.request(`${origin}/api/auth/callback?code=example`, {
      headers: { Cookie: cookie(start, "jiaoji_login") },
    });
    expect(callback.headers.get("Location")).toBe("/register");
    return cookie(callback, "jiaoji_registration");
  }

  const form = {
    display_name: "李四",
    terms_version: REGISTRATION_VERSIONS.terms,
    privacy_version: REGISTRATION_VERSIONS.privacy,
  };
  const post = (registration: string, body: object) =>
    app.request(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { Cookie: registration, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  async function details(Cookie: string) {
    const response = await app.request(`${origin}/api/auth/registration`, { headers: { Cookie } });
    return (await response.json()) as { draft_id: string };
  }

  it("注册进度只关联当前流程，保留政策版本和原入口，不返回登录信息", async () => {
    expect((await app.request(`${origin}/api/auth/registration`)).status).toBe(401);
    const first = await pendingRegistration("/start?code=ABC234");
    const info = await details(first);
    expect(info).toEqual({
      policy_versions: { ...REGISTRATION_VERSIONS, match: "v1" },
      return_to: "/start?code=ABC234",
      draft_id: expect.stringMatching(/^[\da-f-]{36}$/),
    });
    expect(await details(first)).toEqual(info);
    const next = await pendingRegistration("/start?code=BMDKJY");
    const other = await details(next);
    expect(other).toMatchObject({ return_to: "/start?code=BMDKJY" });
    expect(other.draft_id).not.toBe(info.draft_id);
    expect((await post(next, { ...form, draft_id: info.draft_id })).status).toBe(409);
    expect(await details(next)).toEqual(other);
  });

  it("带邀请码注册后加入活动；码不可用时账号照建，并说明原因", async () => {
    const ok = await post(await pendingRegistration("/start"), { ...form, invite_code: "ABC234" });
    expect(ok.status).toBe(201);
    const user = (await ok.json()) as { id: string; invite: unknown };
    expect(user.invite).toEqual({ state: "active" });
    expect(joined).toEqual([{ userId: user.id, code: "ABC234" }]);

    const full = await post(await pendingRegistration("/start"), {
      ...form,
      invite_code: "FULL88",
    });
    expect(full.status).toBe(201);
    expect(((await full.json()) as { invite: unknown }).invite).toEqual({
      error: { code: "conflict", message: "名额已满" },
    });

    const bad = await post(await pendingRegistration("/start"), { ...form, invite_code: "a b" });
    expect(bad.status).toBe(422);
    expect(await testDb.db.select().from(users)).toHaveLength(2);
  });
});
