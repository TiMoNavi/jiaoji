import { createDb } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { parse } from "hono/utils/cookie";
import type { Context } from "hono";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { createAccountService, day, presentAccount } from "../account/service";
import type { Identity, PolicyVersions } from "../account/service";
import { createLogto } from "./logto";
import type { LoginFlow, OidcSettings } from "./logto";
import { createAuthStore } from "./store";

const loginLifetime = 10 * 60 * 1000;
const sessionLifetime = 7 * day;
const sessionCookie = "jiaoji_session";
const flowCookie = "jiaoji_login";
const registrationCookie = "jiaoji_registration";
type Registration = { claims: Identity[]; returnTo: string };
type IdentitySettings = OidcSettings & {
  versions: PolicyVersions;
  secure: boolean;
  /** 前端的注册页路径（如 /register）。不设时用本模块自带的简易 HTML 页 */
  registerPage?: string;
};
/** 注册成功后用邀请码加入活动。由组装处注入活动模块的实现，身份模块不依赖活动模块 */
export type JoinByInvite = (userId: string, code: string) => Promise<{ state: string }>;
const INVITE_CODE = /^[A-Za-z0-9]{4,16}$/;
type LoginProvider = ReturnType<typeof createLogto>;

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

function writeOrigin(c: Context, origin: string) {
  if (c.req.header("Origin") !== origin) throw new AppError("forbidden", "请从本站页面提交");
}

async function readInput(c: Context): Promise<Record<string, unknown>> {
  try {
    const type = c.req.header("Content-Type")?.split(";")[0];
    const result: unknown =
      type === "application/x-www-form-urlencoded"
        ? await c.req.parseBody()
        : type === "application/json"
          ? await c.req.json()
          : null;
    if (result && typeof result === "object" && !Array.isArray(result))
      return result as Record<string, unknown>;
  } catch {
    // 无效的请求体统一由下一行返回。
  }
  throw new AppError("bad_request", "请求体格式无效");
}

const htmlEscape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );

function registrationPage(versions: PolicyVersions, message?: string) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>完成注册 · 交集</title>
    <main><h1>完成注册</h1>${message ? `<p role="alert">${htmlEscape(message)}</p>` : ""}
    <form method="post" action="/api/auth/register">
      <p><label>昵称 <input name="display_name" autocomplete="nickname" required maxlength="40"></label></p>
      <p><label><input type="checkbox" name="privacy_version" value="${htmlEscape(versions.privacy)}" required> 我同意 <a href="/privacy">隐私政策</a></label></p>
      <p><label><input type="checkbox" name="terms_version" value="${htmlEscape(versions.terms)}" required> 我同意 <a href="/terms">服务条款</a></label></p>
      <button type="submit">完成注册</button>
    </form></main></html>`;
}

export function createIdentityModule(
  db: Db,
  settings: IdentitySettings,
  login = createLogto(settings) as LoginProvider,
  clock = () => new Date(),
) {
  const origin = settings.callback.origin;
  const store = createAuthStore(db, clock);
  const accounts = createAccountService(db, settings.versions, clock);
  const routes = new Hono();
  let joinByInvite: JoinByInvite | undefined;

  const cookies = { httpOnly: true, secure: settings.secure, sameSite: "Lax" as const, path: "/" };
  const clear = (c: Context, name: string) => setCookie(c, name, "", { ...cookies, maxAge: 0 });
  const issue = (c: Context, name: string, token: string, lifetime: number) =>
    setCookie(c, name, token, { ...cookies, maxAge: lifetime / 1000 });

  async function authorize(c: Context) {
    const token = getCookie(c, sessionCookie);
    return token ? store.session(token) : null;
  }

  async function requireAccount(c: Context) {
    const user = await authorize(c);
    if (!user) throw new AppError("unauthorized", "请先登录");
    return user;
  }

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

  async function beginLogin(c: Context, returnTo: string | undefined, rawHint: string | undefined) {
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
  }

  routes.get("/auth/login", (c) =>
    beginLogin(c, c.req.query("return_to"), c.req.query("login_hint")),
  );

  routes.post("/auth/login", async (c) => {
    writeOrigin(c, origin);
    const body = await readInput(c);
    return beginLogin(
      c,
      typeof body.return_to === "string" ? body.return_to : undefined,
      typeof body.login_hint === "string" ? body.login_hint : undefined,
    );
  });

  routes.get("/auth/callback", async (c) => {
    const token = getCookie(c, flowCookie);
    clear(c, flowCookie);
    const flow = token ? await store.consumeFlow<LoginFlow>(token) : null;
    if (!flow) throw new AppError("unauthorized", "登录已过期，请重新登录");
    const claims = await login.finish(new URL(c.req.url).search, flow);
    const user = await accounts.signIn(claims);
    if (!user) {
      const token = await store.issueFlow<Registration>(
        { claims, returnTo: flow.returnTo },
        loginLifetime,
      );
      issue(c, registrationCookie, token, loginLifetime);
      return c.redirect(settings.registerPage ?? "/api/auth/register", 303);
    }
    issue(c, sessionCookie, await store.issueSession(user.id, sessionLifetime), sessionLifetime);
    return c.redirect(flow.returnTo, 303);
  });

  /** 前端注册页读取：是否有待完成的注册、当前政策版本、注册后回到哪里（可能带活动邀请码） */
  routes.get("/auth/registration", async (c) => {
    const token = getCookie(c, registrationCookie);
    const registration = token ? await store.readFlow<Registration>(token) : null;
    if (!registration) throw new AppError("unauthorized", "注册已过期，请重新登录");
    return c.json({ policy_versions: accounts.versions, return_to: registration.returnTo });
  });

  routes.get("/auth/register", async (c) => {
    const token = getCookie(c, registrationCookie);
    if (!token || !(await store.readFlow<Registration>(token))) {
      throw new AppError("unauthorized", "注册已过期，请重新登录");
    }
    return c.html(registrationPage(accounts.versions));
  });

  routes.post("/auth/register", async (c) => {
    writeOrigin(c, origin);
    const body = await readInput(c);
    const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
    const inviteCode = typeof body.invite_code === "string" ? body.invite_code.trim() : "";
    if (inviteCode && !INVITE_CODE.test(inviteCode)) {
      throw new AppError("validation_failed", "邀请码格式不对");
    }
    const birthYear =
      typeof body.birth_year === "string" && /^\d{4}$/.test(body.birth_year)
        ? Number(body.birth_year)
        : body.birth_year;
    const token = getCookie(c, registrationCookie);
    const browserForm = c.req
      .header("Content-Type")
      ?.startsWith("application/x-www-form-urlencoded");
    const onboardingError = (err: AppError) => {
      if (browserForm)
        return c.html(
          registrationPage(accounts.versions, err.message),
          err.code === "age_restricted" ? 451 : 422,
        );
      throw err;
    };
    if (!token || !(await store.readFlow<Registration>(token))) {
      throw new AppError("unauthorized", "注册已过期，请重新登录");
    }
    if (
      displayName.length < 1 ||
      displayName.length > 40 ||
      (birthYear !== undefined && typeof birthYear !== "number")
    ) {
      return onboardingError(new AppError("validation_failed", "请输入昵称和有效出生年份"));
    }
    if (
      body.privacy_version !== accounts.versions.privacy ||
      body.terms_version !== accounts.versions.terms
    ) {
      return onboardingError(
        new AppError("validation_failed", "请先同意当前版本的隐私政策和服务条款"),
      );
    }
    const registration = await store.consumeFlow<Registration>(token);
    if (!registration) throw new AppError("unauthorized", "注册已过期，请重新登录");
    clear(c, registrationCookie);
    const user = await accounts.onboard(registration.claims, {
      displayName,
      ...(typeof birthYear === "number" ? { birthYear } : {}),
      privacyVersion: accounts.versions.privacy,
      termsVersion: accounts.versions.terms,
    });
    issue(c, sessionCookie, await store.issueSession(user.id, sessionLifetime), sessionLifetime);
    // 账号已经建好；邀请码失效、满员等问题不回滚注册，原样告诉前端
    let invite: { state: string } | { error: { code: string; message: string } } | undefined;
    if (inviteCode && joinByInvite) {
      invite = await joinByInvite(user.id, inviteCode).catch((error: unknown) => ({
        error:
          error instanceof AppError
            ? { code: error.code, message: error.message }
            : { code: "internal", message: "加入活动失败，请稍后在活动页重试" },
      }));
    }
    return browserForm
      ? c.redirect(registration.returnTo, 303)
      : c.json({ ...presentAccount(user), ...(invite ? { invite } : {}) }, 201);
  });

  routes.post("/auth/logout", async (c) => {
    writeOrigin(c, origin);
    const token = getCookie(c, sessionCookie);
    if (token) await store.revokeSession(token);
    clear(c, sessionCookie);
    return c.body(null, 204);
  });

  routes.get("/account/me", async (c) => c.json(presentAccount(await requireAccount(c))));
  routes.get("/account/consents", async (c) => {
    const user = await requireAccount(c);
    return c.json({
      consents: await accounts.consents(user.id),
      policy_versions: accounts.versions,
    });
  });
  routes.patch("/account/consents/match", async (c) => {
    writeOrigin(c, origin);
    const user = await requireAccount(c);
    const { granted, policy_version: version } = await readInput(c);
    if (typeof granted !== "boolean" || (granted && typeof version !== "string")) {
      throw new AppError("validation_failed", "请选择是否授权并确认当前政策版本");
    }
    await accounts.matchConsent(user.id, granted, granted ? (version as string) : "");
    return c.body(null, 204);
  });
  routes.patch("/account/handle", async (c) => {
    writeOrigin(c, origin);
    const user = await requireAccount(c);
    const { handle } = await readInput(c);
    if (typeof handle !== "string") throw new AppError("validation_failed", "请输入主页地址");
    return c.json(presentAccount(await accounts.rename(user.id, handle)));
  });
  routes.get("/account/handles/:handle", async (c) => {
    const result = await accounts.lookupHandle(c.req.param("handle"));
    if (!result) throw new AppError("not_found", "主页地址不存在");
    return c.json(result);
  });
  routes.get("/account/export", async (c) => {
    const user = await requireAccount(c);
    c.header("Content-Disposition", 'attachment; filename="jiaoji-account.json"');
    return c.json(await accounts.exportAccount(user));
  });
  routes.delete("/account/me", async (c) => {
    writeOrigin(c, origin);
    const user = await requireAccount(c);
    await accounts.requestDeletion(user.id);
    clear(c, sessionCookie);
    return c.body(null, 202);
  });

  const register: ApiModule = (api) => {
    api.route("/", routes);
  };
  return {
    register,
    /** 注入“用邀请码加入活动”，注册接口收到 invite_code 时调用 */
    onInvite(join: JoinByInvite) {
      joinByInvite = join;
    },
    authenticate(request: Request) {
      const token = parse(request.headers.get("Cookie") ?? "", sessionCookie)[sessionCookie];
      return token ? store.session(token).then((user) => user?.id ?? null) : Promise.resolve(null);
    },
  };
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
