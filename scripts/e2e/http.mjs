import { gateway, origin } from "./config.mjs";

export function step(title) {
  console.info(`✔ ${title}`);
}

export function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail ? `：${JSON.stringify(detail)}` : ""}`);
}

export async function until(label, check, seconds = 90) {
  const deadline = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`等不到：${label}${last ? `（${last.message}）` : ""}`);
}

// 不让单次请求卡住整套检查。真实上游保持脚本原有的轮询上限。
export function requestUrl(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
}

/** 一个浏览器：自己的 Cookie，经网关访问 */
function browser() {
  const jar = new Map();
  return async (path, { method = "GET", body, expect, inviteCode } = {}) => {
    const response = await requestUrl(`${gateway}${path}`, {
      method,
      redirect: "manual",
      headers: {
        Origin: origin,
        ...(inviteCode ? { "X-Invite-Code": inviteCode } : {}),
        Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      if (pair.slice(at + 1)) jar.set(name, pair.slice(at + 1));
      else jar.delete(name);
    }
    const text = await response.text();
    if (expect) {
      // 路径可能包含回调参数或邀请码，响应中也可能有用户资料。
      assert(response.status === expect, `${method} 请求应该返回 ${expect}`, {
        status: response.status,
      });
    }
    const json = response.headers.get("content-type")?.includes("json");
    return {
      status: response.status,
      headers: response.headers,
      data: json ? JSON.parse(text) : text,
    };
  };
}

export async function register(name, displayName, extra = {}) {
  const request = browser();
  const login = await request(`/api/auth/login?return_to=/workspace&login_hint=${name}`, {
    expect: 303,
  });
  const provider = await requestUrl(login.headers.get("location"), { redirect: "manual" });
  const callback = new URL(provider.headers.get("location"));
  assert(callback.origin === origin, "回调没有指向站点来源");
  await request(`${callback.pathname}${callback.search}`, { expect: 303 });
  const { data } = await request("/api/auth/registration", { expect: 200 });
  const account = await request("/api/auth/register", {
    method: "POST",
    expect: 201,
    body: {
      display_name: displayName,
      terms_version: data.policy_versions.terms,
      privacy_version: data.policy_versions.privacy,
      ...extra,
    },
  });
  await request("/api/account/me", { expect: 200 });
  return { request, id: account.data.id, invite: account.data.invite };
}
