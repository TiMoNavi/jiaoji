import type { Db } from "@jiaoji/db";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { AppError } from "@jiaoji/server";
import { createAccountService, day, type Identity, type PolicyVersions } from "../account/service";
import type { createLogto, OidcSettings } from "./logto";
import { createAuthStore } from "./store";

export const loginLifetime = 10 * 60 * 1000;
export const sessionLifetime = 7 * day;
export const sessionCookie = "jiaoji_session";
export const flowCookie = "jiaoji_login";
export const registrationCookie = "jiaoji_registration";
export type Registration = {
  claims: Identity[];
  returnTo: string;
  /** 仅区分同一浏览器内先后的注册草稿，与登录凭据无关。兼容部署前已签发的流程。 */
  draftId?: string;
};
export type IdentitySettings = OidcSettings & {
  versions: PolicyVersions;
  secure: boolean;
  /** 前端的注册页路径（如 /register）。不设时用本模块自带的简易 HTML 页 */
  registerPage?: string;
};
/** 注册成功后用邀请码加入活动。由组装处注入活动模块的实现，身份模块不依赖活动模块 */
export type JoinByInvite = (userId: string, code: string) => Promise<{ state: string }>;
export type LoginProvider = ReturnType<typeof createLogto>;

export async function readInput(c: Context): Promise<Record<string, unknown>> {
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

export function createAuthRuntime(
  db: Db,
  settings: IdentitySettings,
  login: LoginProvider,
  clock: () => Date,
) {
  const origin = settings.callback.origin;
  const store = createAuthStore(db, clock);
  const accounts = createAccountService(db, settings.versions, clock);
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

  return { origin, store, accounts, login, settings, issue, clear, requireAccount };
}

export type AuthRuntime = ReturnType<typeof createAuthRuntime> & { joinByInvite?: JoinByInvite };
