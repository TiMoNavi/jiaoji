import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { AppError, requireOrigin } from "@jiaoji/server";
import { presentAccount, type PolicyVersions } from "../account/service";
import {
  readInput,
  registrationCookie,
  sessionCookie,
  sessionLifetime,
  type AuthRuntime,
  type Registration,
} from "./runtime";

const INVITE_CODE = /^[A-Za-z0-9]{4,16}$/;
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

function registrationFields(body: Record<string, unknown>) {
  const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
  const inviteCode = typeof body.invite_code === "string" ? body.invite_code.trim() : "";
  if (inviteCode && !INVITE_CODE.test(inviteCode)) {
    throw new AppError("validation_failed", "邀请码格式不对");
  }
  return { displayName, inviteCode };
}

async function applyRegistration(
  c: Context,
  auth: AuthRuntime,
  token: string,
  fields: ReturnType<typeof registrationFields>,
  browserForm: boolean | undefined,
) {
  const { accounts, store, clear, issue } = auth;
  const { displayName, inviteCode } = fields;
  const registration = await store.consumeFlow<Registration>(token);
  if (!registration) throw new AppError("unauthorized", "注册已过期，请重新登录");
  clear(c, registrationCookie);
  const user = await accounts.onboard(registration.claims, {
    displayName,
    privacyVersion: accounts.versions.privacy,
    termsVersion: accounts.versions.terms,
  });
  issue(c, sessionCookie, await store.issueSession(user.id, sessionLifetime), sessionLifetime);
  const { joinByInvite } = auth;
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
}

async function submitRegistration(c: Context, auth: AuthRuntime) {
  const { origin, accounts, store } = auth;
  requireOrigin(c, origin);
  const body = await readInput(c);
  const fields = registrationFields(body);
  const { displayName } = fields;
  const token = getCookie(c, registrationCookie);
  const browserForm = c.req.header("Content-Type")?.startsWith("application/x-www-form-urlencoded");
  const onboardingError = (err: AppError) => {
    if (browserForm) return c.html(registrationPage(accounts.versions, err.message), 422);
    throw err;
  };
  const registration = token ? await store.readFlow<Registration>(token) : null;
  if (!token || !registration) {
    throw new AppError("unauthorized", "注册已过期，请重新登录");
  }
  if (body.draft_id !== undefined && body.draft_id !== registration.draftId)
    throw new AppError("conflict", "注册页面已变化，请刷新后核对账号再填写");
  if (displayName.length < 1 || displayName.length > 40) {
    return onboardingError(new AppError("validation_failed", "请输入 1 到 40 个字的昵称"));
  }
  if (
    body.privacy_version !== accounts.versions.privacy ||
    body.terms_version !== accounts.versions.terms
  ) {
    return onboardingError(
      new AppError("validation_failed", "请先同意当前版本的隐私政策和服务条款"),
    );
  }
  return applyRegistration(c, auth, token, fields, browserForm);
}

export function registerRegistration(routes: Hono, auth: AuthRuntime) {
  const { accounts, store } = auth;
  /** 前端注册页读取：是否有待完成的注册、当前政策版本、注册后回到哪里（可能带活动邀请码） */
  routes.get("/auth/registration", async (c) => {
    const token = getCookie(c, registrationCookie);
    const registration = token ? await store.readFlow<Registration>(token) : null;
    if (!registration) throw new AppError("unauthorized", "注册已过期，请重新登录");
    c.header("Cache-Control", "no-store");
    return c.json({
      policy_versions: accounts.versions,
      return_to: registration.returnTo,
      draft_id: registration.draftId,
    });
  });

  routes.get("/auth/register", async (c) => {
    const token = getCookie(c, registrationCookie);
    if (!token || !(await store.readFlow<Registration>(token))) {
      throw new AppError("unauthorized", "注册已过期，请重新登录");
    }
    return c.html(registrationPage(accounts.versions));
  });
  routes.post("/auth/register", (c) => submitRegistration(c, auth));
}
