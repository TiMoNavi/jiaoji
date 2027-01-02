import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { AppError, requireOrigin } from "@jiaoji/server";
import type { LoginFlow } from "./logto";
import {
  flowCookie,
  registrationCookie,
  sessionCookie,
  loginLifetime,
  sessionLifetime,
  readInput,
  type AuthRuntime,
  type Registration,
} from "./runtime";

function hasControlCharacters(value: string) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function internalPath(value: string | null | undefined, origin: string) {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  try {
    const url = new URL(value, origin);
    return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}

function startLogin({ store, origin, login, issue }: AuthRuntime) {
  return async function beginLogin(
    c: Context,
    returnTo: string | undefined,
    rawHint: string | undefined,
  ) {
    if (!(await store.allow("login", 120, 60_000))) {
      c.header("Retry-After", "60");
      throw new AppError("rate_limited", "登录请求过多，请稍后再试");
    }
    const existingFlow = getCookie(c, flowCookie);
    if (existingFlow) await store.consumeFlow(existingFlow);
    const hint = rawHint?.trim();
    const loginHint = hint && hint.length <= 254 && !hasControlCharacters(hint) ? hint : undefined;
    const { flow, url } = await login
      // 没说回哪里的登录（比如从别处直接点“登录”），回到 /go 按身份分流
      .start(internalPath(returnTo ?? "/go", origin), loginHint)
      .catch(() => {
        throw new AppError("upstream_failed", "身份服务暂不可用");
      });
    issue(c, flowCookie, await store.issueFlow(flow, loginLifetime), loginLifetime);
    return c.redirect(url.href, 303);
  };
}

function registerCallback(routes: Hono, auth: AuthRuntime) {
  const { clear, store, login, accounts, issue, settings } = auth;
  routes.get("/auth/callback", async (c) => {
    const token = getCookie(c, flowCookie);
    clear(c, flowCookie);
    const flow = token ? await store.consumeFlow<LoginFlow>(token) : null;
    if (!flow) throw new AppError("unauthorized", "登录已过期，请重新登录");
    const claims = await login.finish(new URL(c.req.url).search, flow);
    const user = await accounts.signIn(claims);
    if (!user) {
      const token = await store.issueFlow<Registration>(
        { claims, returnTo: flow.returnTo, draftId: randomUUID() },
        loginLifetime,
      );
      issue(c, registrationCookie, token, loginLifetime);
      return c.redirect(settings.registerPage ?? "/api/auth/register", 303);
    }
    issue(c, sessionCookie, await store.issueSession(user.id, sessionLifetime), sessionLifetime);
    return c.redirect(flow.returnTo, 303);
  });
}

export function registerLogin(routes: Hono, auth: AuthRuntime) {
  const { origin } = auth;
  const beginLogin = startLogin(auth);
  routes.get("/auth/login", (c) =>
    beginLogin(c, c.req.query("return_to"), c.req.query("login_hint")),
  );

  routes.post("/auth/login", async (c) => {
    requireOrigin(c, origin);
    const body = await readInput(c);
    return beginLogin(
      c,
      typeof body.return_to === "string" ? body.return_to : undefined,
      typeof body.login_hint === "string" ? body.login_hint : undefined,
    );
  });
  registerCallback(routes, auth);
}
