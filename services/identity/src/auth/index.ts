import { createDb } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { parse } from "hono/utils/cookie";
import { AppError, requireOrigin, type ApiModule } from "@jiaoji/server";
import { createLogto } from "./logto";
import {
  createAuthRuntime,
  sessionCookie,
  type AuthRuntime,
  type JoinByInvite,
  type LoginProvider,
  type IdentitySettings,
} from "./runtime";
import { registerLogin } from "./login";
import { registerRegistration } from "./registration";
import { registerAccount } from "./account";

export type { JoinByInvite } from "./runtime";

function configureRoutes(routes: Hono) {
  routes.use("/auth/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    // 不能用 no-referrer：浏览器会把注册表单的 Origin 发成 null，过不了来源检查。
    // strict-origin 只带来源，不会泄露回调地址里的授权码。
    c.header("Referrer-Policy", "strict-origin");
    await next();
  });
  routes.use("/account/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  for (const path of [
    "/auth/login",
    "/auth/register",
    "/account/handle",
    "/account/consents/match",
  ]) {
    routes.use(
      path,
      bodyLimit({
        maxSize: 8192,
        onError: () => {
          throw new AppError("payload_too_large", "请求体超出限制");
        },
      }),
    );
  }
}

function registerLogout(routes: Hono, { origin, store, clear }: AuthRuntime) {
  routes.post("/auth/logout", async (c) => {
    requireOrigin(c, origin);
    const token = getCookie(c, sessionCookie);
    if (token) await store.revokeSession(token);
    clear(c, sessionCookie);
    return c.body(null, 204);
  });
}

export function createIdentityModule(
  db: Db,
  settings: IdentitySettings,
  login = createLogto(settings) as LoginProvider,
  clock = () => new Date(),
) {
  const auth: AuthRuntime = createAuthRuntime(db, settings, login, clock);
  const routes = new Hono();
  configureRoutes(routes);
  registerLogin(routes, auth);
  registerRegistration(routes, auth);
  registerLogout(routes, auth);
  registerAccount(routes, auth);

  const register: ApiModule = (api) => {
    api.route("/", routes);
  };
  return {
    register,
    /** 注入“用邀请码加入活动”，注册接口收到 invite_code 时调用 */
    onInvite(join: JoinByInvite) {
      auth.joinByInvite = join;
    },
    authenticate(request: Request) {
      const token = parse(request.headers.get("Cookie") ?? "", sessionCookie)[sessionCookie];
      return token
        ? auth.store.session(token).then((user) => user?.id ?? null)
        : Promise.resolve(null);
    },
  };
}

function checkLoginUrls(issuer: URL, callback: URL, env: NodeJS.ProcessEnv) {
  for (const url of [issuer, callback]) {
    if (
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      (url.protocol !== "https:" &&
        (url.protocol !== "http:" ||
          env.NODE_ENV === "production" ||
          !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    ) {
      throw new Error("OIDC issuer 和账号入口需要 HTTPS，本地回环地址可用 HTTP");
    }
  }
}

export function createIdentityModuleFromEnv(env = process.env, shared?: Db) {
  if (!env.LOGTO_ISSUER) return;
  const issuer = new URL(env.LOGTO_ISSUER);
  if (
    !env.AUTH_PUBLIC_ORIGIN ||
    !env.LOGTO_CLIENT_ID ||
    !env.LOGTO_CLIENT_SECRET ||
    !env.IDENTITY_HASH_KEY ||
    !env.DATABASE_URL ||
    !env.TERMS_POLICY_VERSION ||
    !env.PRIVACY_POLICY_VERSION ||
    !env.MATCH_POLICY_VERSION
  ) {
    throw new Error("Logto 账号模块配置不完整，请检查 infra/logto/README.md");
  }
  if (env.IDENTITY_HASH_KEY.length < 32) throw new Error("IDENTITY_HASH_KEY 至少需要 32 个字符");
  const callback = new URL("/api/auth/callback", env.AUTH_PUBLIC_ORIGIN);
  checkLoginUrls(issuer, callback, env);
  const db = shared ?? createDb(env.DATABASE_URL).db;
  return createIdentityModule(db, {
    issuer,
    callback,
    clientId: env.LOGTO_CLIENT_ID,
    clientSecret: env.LOGTO_CLIENT_SECRET,
    identityKey: env.IDENTITY_HASH_KEY,
    secure: callback.protocol === "https:",
    activateWechat: env.LOGTO_WECHAT_ENABLED === "true",
    wechatTargets: {
      mp: env.LOGTO_WECHAT_MP_TARGET ?? "wechat",
      open: env.LOGTO_WECHAT_OPEN_TARGET ?? "wechat-web",
    },
    ...(env.AUTH_REGISTER_PAGE ? { registerPage: env.AUTH_REGISTER_PAGE } : {}),
    versions: {
      terms: env.TERMS_POLICY_VERSION,
      privacy: env.PRIVACY_POLICY_VERSION,
      match: env.MATCH_POLICY_VERSION,
    },
  });
}
