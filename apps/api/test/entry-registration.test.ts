import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { createIdentityModule } from "@jiaoji/identity/auth";
import { SIGNUP_INTERNAL } from "@jiaoji/schema";
import { AppError, createApp, registrationInviteHeader } from "@jiaoji/server";
import { internalGuard, internalHandler } from "@jiaoji/service-kit";
import { createEntry } from "../src/app";
import { urls } from "./entry-fixture";

const origin = "https://site.example.invalid";
const settings = {
  issuer: new URL("https://login.example.invalid"),
  callback: new URL("/api/auth/callback", origin),
  clientId: "sample",
  clientSecret: randomUUID(),
  identityKey: randomUUID(),
  secure: true,
  activateWechat: false,
  wechatTargets: { mp: "wechat", open: "wechat-web" },
  versions: { terms: "v1", privacy: "v1", match: "v1" },
};
const login = {
  start: async (returnTo: string) => ({
    flow: { returnTo, state: "s", nonce: "n", verifier: "v" },
    url: settings.issuer,
  }),
  finish: async () => [{ provider: "logto", subject: randomUUID() }],
};
let storage: Awaited<ReturnType<typeof createTestDb>>;
let identity: ReturnType<typeof createIdentityModule>;
beforeAll(async () => {
  storage = await createTestDb();
  identity = createIdentityModule(storage.db as unknown as Db, settings, login);
}, 60_000);
afterAll(async () => storage?.pg.close());

function entry() {
  const secret = randomUUID();
  const callers = { api: createHash("sha256").update(secret).digest("hex") };
  const token = "api." + secret;
  const account = createApp([identity.register]).app;
  const join = vi.fn(async ({ code }: { user_id: string; code: string }) => {
    if (code === "FULL") throw new AppError("conflict", "报名名额已满");
    return { state: "active" };
  });
  const signup = internalHandler(
    { join: SIGNUP_INTERNAL.join },
    { join },
    internalGuard("signup", "api", { callers, token: randomUUID() }),
  );
  const calls: { path: string; id: string | null; marker: boolean }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { origin, pathname } = new URL(request.url);
    calls.push({
      path: pathname,
      id: request.headers.get("x-request-id"),
      marker: request.headers.has(registrationInviteHeader),
    });
    if (origin === urls.identity) return account.fetch(request);
    if (origin === urls.event && pathname === "/internal/signup/join")
      return signup("join", request);
    throw new Error("注册不需要其他服务");
  };
  const app = createEntry({ urls, origin, token, fetch });
  return { app, join, calls };
}

const cookie = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(name + "="))
    ?.split(";")[0] ?? "";

async function register(code: string, form = false, terms = "v1") {
  const test = entry();
  const start = await test.app.request("/api/auth/login?return_to=/start");
  const callback = await test.app.request("/api/auth/callback", {
    headers: { cookie: cookie(start, "jiaoji_login") },
  });
  expect(callback.headers.get("location")).toBe("/api/auth/register");
  const body = {
    display_name: "纸桥同学",
    privacy_version: "v1",
    terms_version: terms,
    invite_code: code,
    user_id: randomUUID(),
  };
  const response = await test.app.request("/api/auth/register", {
    method: "POST",
    headers: {
      origin,
      cookie: cookie(callback, "jiaoji_registration"),
      "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
      [registrationInviteHeader]: body.user_id + ".FORGED",
    },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
  });
  expect(response.headers.has(registrationInviteHeader)).toBe(false);
  expect(test.calls.some((call) => call.marker)).toBe(false);
  return { ...test, response, supplied: body.user_id };
}

async function signedIn(response: Response) {
  expect(response.headers.getSetCookie()).toHaveLength(2);
  expect(cookie(response, "jiaoji_registration")).toBe("jiaoji_registration=");
  const session = cookie(response, "jiaoji_session");
  const id = await identity.authenticate(new Request(origin, { headers: { cookie: session } }));
  expect(id).toBeTruthy();
  return id;
}

it("账号注册成功后由入口带本人编号和邀请码报名，凭据、请求号和两条会话 Cookie 保留", async () => {
  const { response, supplied, join, calls } = await register("TEST88");
  const id = await signedIn(response);
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ id, invite: { state: "active" } });
  expect(id).not.toBe(supplied);
  expect(join).toHaveBeenCalledExactlyOnceWith({ user_id: id, code: "TEST88" });
  expect(calls.at(-1)).toMatchObject({ path: "/internal/signup/join", id: calls.at(-2)?.id });
  expect(calls.at(-1)?.id).toBeTruthy();
});

it("表单注册保留 303、原跳转地址和会话，只接续一次", async () => {
  const { response, join } = await register("FORM88", true);
  const id = await signedIn(response);
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/start");
  expect(join).toHaveBeenCalledExactlyOnceWith({ user_id: id, code: "FORM88" });
});

it("报名满员只返回报名失败原因，账号仍能使用", async () => {
  const { response, join } = await register("FULL");
  const id = await signedIn(response);
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    id,
    invite: { error: { code: "conflict", message: "报名名额已满" } },
  });
  expect(join).toHaveBeenCalledOnce();
});

it("无邀请码、用户伪造交接头或注册失败时不发报名", async () => {
  const blank = await register("");
  expect(blank.response.status).toBe(201);
  expect(blank.join).not.toHaveBeenCalled();
  const invalid = await register("TEST88", false, "old");
  expect(invalid.response.status).toBe(422);
  expect(invalid.join).not.toHaveBeenCalled();
});
