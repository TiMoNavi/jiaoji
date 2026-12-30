/** 受限账号可以在同一个进程中处理初步资料。注册后报名由入口接续。 */
import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { hostRole, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { finishRegistration, registrationInviteHeader } from "@jiaoji/server";
import { IDENTITY_INTERNAL, SIGNUP_INTERNAL, ONBOARDING_INTERNAL } from "@jiaoji/schema";
import { internalClient } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityModule } from "@jiaoji/identity/auth";
import { verifiedIdentities } from "@jiaoji/identity/auth/logto";
import { createIdentityServiceApp } from "@jiaoji/identity/main";

const token = "i".repeat(32);
const origin = "https://jiaoji.test";
const settings = {
  issuer: new URL("https://logto.test/oidc"),
  callback: new URL("/api/auth/callback", origin),
  clientId: "test",
  clientSecret: "test",
  identityKey: "test-only-identity-hash-key-long-enough",
  secure: true,
  activateWechat: false,
  wechatTargets: { mp: "wechat", open: "wechat-web" },
  versions: { terms: "v1", privacy: "v1", match: "v1" },
};
const login = {
  start: async (returnTo: string) => ({
    flow: { returnTo, state: "s", nonce: "n", verifier: "v" },
    url: new URL("https://logto.test/oidc/auth"),
  }),
  finish: async () =>
    verifiedIdentities(
      { sub: "u1", phone_number: "8613800012345", phone_number_verified: true },
      settings,
    ),
};
const cookie = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${name}=`))
    ?.split(";")[0] ?? "";

type IdentityApp = ReturnType<typeof createIdentityServiceApp>;
type RegisteredAccount = { id: string; invite: unknown };

async function registerWithInvite(app: IdentityApp) {
  const start = await app.request(`${origin}/api/auth/login`);
  const callback = await app.request(`${origin}/api/auth/callback?code=x`, {
    headers: { Cookie: cookie(start, "jiaoji_login") },
  });
  return app.request(`${origin}/api/auth/register`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: cookie(callback, "jiaoji_registration"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      display_name: "甲",
      privacy_version: "v1",
      terms_version: "v1",
      invite_code: "ABCD12",
    }),
  });
}

async function completeInvitedSignup(upstream: Response, peers: Hono, joins: unknown[]) {
  const signups = internalClient("signup", SIGNUP_INTERNAL, {
    url: "http://event",
    token,
    fetch: (async (input, init) => peers.request(String(input), init)) as typeof fetch,
  });
  const registered = await finishRegistration(upstream, (user_id, code) =>
    signups.join({ user_id, code }),
  );
  expect(registered.headers.has(registrationInviteHeader)).toBe(false);
  expect(registered.headers.getSetCookie()).toHaveLength(2);
  expect(registered.status).toBe(201);
  const account = (await registered.json()) as RegisteredAccount;
  expect(account.invite).toEqual({ state: "active" });
  expect(joins).toEqual([{ user_id: account.id, code: "ABCD12" }]);
  return { registered, account };
}

async function verifySessionAndProfile(
  app: IdentityApp,
  registered: Response,
  account: RegisteredAccount,
) {
  const identity = internalClient("identity", IDENTITY_INTERNAL, {
    url: "http://identity",
    token,
    fetch: (async (input, init) => app.request(String(input), init)) as typeof fetch,
  });
  const session = cookie(registered, "jiaoji_session");
  expect(await identity.authenticate({ cookie: session })).toEqual({ user_id: account.id });

  const onboarding = internalClient("onboarding", ONBOARDING_INTERNAL, {
    url: "http://identity",
    token,
    fetch: (async (input, init) => app.request(String(input), init)) as typeof fetch,
  });
  const data = { name: "甲", role: "主持", skills: [], interests: [], material: "" };
  await onboarding.saveOnboarding({ user_id: account.id, data });
  const read = await app.request(origin + "/api/me/onboarding", { headers: { Cookie: session } });
  expect(await read.json()).toMatchObject({ profile: data });
  expect((await app.request(origin + "/api/me/onboarding")).status).toBe(401);
  await identity.rename({ user_id: account.id, display_name: "甲二" });
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 1]).toString("base64");
  await identity.saveAvatar({
    user_id: account.id,
    content_type: "image/jpeg",
    base64: bytes,
    updated_at: new Date(),
  });
  expect((await identity.avatar({ user_id: account.id })).avatar?.base64).toBe(bytes);
  const details = (await identity.account({ user_id: account.id })).account!;
  expect(details.displayName).toBe("甲二");
  expect(details.providers).toContain("phone");
  expect(details.avatarUpdatedAt).toBeInstanceOf(Date);
  await identity.removeAvatar({ user_id: account.id });
  expect((await identity.account({ user_id: randomUUID() })).account).toBeNull();
}

describe("账号服务单独部署", () => {
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let app: IdentityApp;
  const joins: unknown[] = [];
  const peers = new Hono();

  beforeAll(async () => {
    own = await createTestDb();
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${hostRole("identity")}`);
    const db = own.db as unknown as Db;

    peers.post("/internal/signup/join", async (c) => {
      joins.push(await c.req.json());
      return c.json({ state: "active" });
    });
    app = createIdentityServiceApp({
      db,
      identity: createIdentityModule(db, settings, login),
      token,
    });
  }, 90_000);

  afterAll(async () => own?.pg.close());

  it("受限账号下注册并带邀请码，别的服务认得这个会话、读写得到资料", async () => {
    const upstream = await registerWithInvite(app);
    expect(joins).toEqual([]);
    const { registered, account } = await completeInvitedSignup(upstream, peers, joins);
    await verifySessionAndProfile(app, registered, account);
    await expect(own.pg.query("select * from event.events")).rejects.toThrow(/permission denied/);
  });
});
