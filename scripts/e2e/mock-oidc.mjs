/**
 * 联调用的假登录服务：只实现应用用到的那几个 OIDC 端点，不验任何密码。
 * 只监听回环地址，绝不能用于任何对外的环境。
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer } from "node:http";
import { registrationClaims } from "./registration-identities.mjs";

const base64url = (value) => Buffer.from(value).toString("base64url");
const USER = /^[a-z][a-z0-9-]{0,30}$/;

function signer() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-384" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "e2e", alg: "ES384", use: "sig" };
  const jwt = (claims) => {
    const body = `${base64url(JSON.stringify({ alg: "ES384", kid: "e2e" }))}.${base64url(JSON.stringify(claims))}`;
    return `${body}.${sign("SHA384", Buffer.from(body), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url")}`;
  };
  return { jwk, jwt };
}

const json = (res, status, data) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
};

function discovery(issuer) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/auth`,
    token_endpoint: `${issuer}/token`,
    userinfo_endpoint: `${issuer}/me`,
    jwks_uri: `${issuer}/jwks`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["ES384"],
    token_endpoint_auth_methods_supported: ["client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
  };
}

function authorize(query, res, { clientId, redirectUri, codes }) {
  if (query.get("client_id") !== clientId || query.get("redirect_uri") !== redirectUri) {
    return json(res, 400, { error: "invalid_request" });
  }
  const user = query.get("login_hint") ?? "";
  if (!USER.test(user)) {
    // 浏览器里手动联调：点一个名字就算登录
    const links = ["alice", "bob"].map((name) => {
      const next = new URLSearchParams(query);
      next.set("login_hint", name);
      return `<p><a href="/oidc/auth?${next.toString().replaceAll("&", "&amp;")}">以测试用户 ${name} 登录</a></p>`;
    });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<!doctype html><title>联调登录</title>${links.join("")}`);
  }
  const code = randomBytes(24).toString("base64url");
  codes.set(code, {
    user,
    nonce: query.get("nonce"),
    challenge: query.get("code_challenge"),
  });
  const target = new URL(redirectUri);
  target.searchParams.set("code", code);
  target.searchParams.set("state", query.get("state") ?? "");
  res.writeHead(302, { Location: target.href });
  return res.end();
}

async function exchange(req, res, { codes, tokens, clientId, issuer, jwt }) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = new URLSearchParams(raw);
  const grant = codes.get(body.get("code"));
  codes.delete(body.get("code"));
  const challenge = createHash("sha256")
    .update(body.get("code_verifier") ?? "")
    .digest("base64url");
  if (!grant || grant.challenge !== challenge) return json(res, 400, { error: "invalid_grant" });
  const access = randomBytes(24).toString("base64url");
  tokens.set(access, grant.user);
  const now = Math.floor(Date.now() / 1000);
  return json(res, 200, {
    access_token: access,
    token_type: "Bearer",
    expires_in: 300,
    id_token: jwt({
      iss: issuer,
      sub: grant.user,
      aud: clientId,
      nonce: grant.nonce,
      iat: now,
      exp: now + 300,
    }),
  });
}

export function createMockOidcHandler({ issuer, clientId, redirectUri }) {
  if (process.env.NODE_ENV === "production") throw new Error("假登录服务不能用于生产环境");
  const { jwk, jwt } = signer();
  const tokens = new Map();
  const context = { issuer, clientId, redirectUri, jwt, codes: new Map(), tokens };
  return async (req, res) => {
    const url = new URL(req.url, issuer);
    if (url.pathname === "/oidc/.well-known/openid-configuration")
      return json(res, 200, discovery(issuer));
    if (url.pathname === "/oidc/jwks") return json(res, 200, { keys: [jwk] });
    if (url.pathname === "/oidc/auth") return authorize(url.searchParams, res, context);
    if (url.pathname === "/oidc/token" && req.method === "POST") return exchange(req, res, context);
    if (url.pathname === "/oidc/me") {
      const user = tokens.get((req.headers.authorization ?? "").replace(/^Bearer /i, ""));
      return user
        ? json(res, 200, { sub: user, ...registrationClaims(user) })
        : json(res, 401, { error: "invalid_token" });
    }
    return json(res, 404, { error: "not_found" });
  };
}

export function startMockOidc({ port, clientId, redirectUri }) {
  const issuer = `http://localhost:${port}/oidc`;
  const server = createServer(createMockOidcHandler({ issuer, clientId, redirectUri }));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ issuer, close: () => server.close() }));
  });
}
