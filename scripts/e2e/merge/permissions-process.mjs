import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

function matchSettings({ logins, ports, shared, tokens }) {
  const address = (port) => "http://127.0.0.1:" + port;
  return {
    AUTH_PUBLIC_ORIGIN: shared.AUTH_PUBLIC_ORIGIN,
    EVENT_CONSUMERS_ENABLED: "1",
    REDIS_URL: shared.REDIS_URL,
    INTERNAL_CALLER_HASHES: shared.INTERNAL_CALLER_HASHES,
    IDENTITY_SERVICE_URL: address(ports.identity),
    CONTACT_SERVICE_URL: address(ports.contact),
    EVENT_SERVICE_URL: address(ports.event),
    PROFILE_SERVICE_URL: address(ports.profile),
    DATABASE_URL: logins.match.url,
    SERVICE_TOKEN: tokens.match,
    MATCH_PORT: String(ports.match),
    DEEPSEEK_API_KEY: "e2e",
    DEEPSEEK_BASE_URL: address(9),
  };
}

export function isolatedLaunch(name, env, config) {
  const { contactKey, logins, tokens } = config;
  if (env.SERVICE_TOKEN !== tokens[name]) return false;
  if (logins[name] && env.DATABASE_URL !== logins[name].url) return false;
  if (name === "contact") {
    if (env.CONTACT_ENCRYPTION_KEY !== contactKey) return false;
  } else if (Object.values(env).some((value) => value?.includes(contactKey))) return false;
  if ((name === "file") !== Boolean(env.MATERIAL_REDACTION_KEY)) return false;
  if (name !== "match") return true;
  if (!isDeepStrictEqual(env, matchSettings(config))) return false;
  const forbidden = [
    ...Object.values(logins)
      .filter((entry) => entry !== logins.match)
      .map((entry) => entry.password),
    ...Object.entries(tokens)
      .filter(([host]) => host !== "match")
      .map(([, token]) => token),
  ];
  return Object.values(env).every((value) => forbidden.every((secret) => !value.includes(secret)));
}

async function call(send, config, service, method, body) {
  const port = service === "contact" ? config.ports.contact : config.ports.file;
  return send(`http://127.0.0.1:${port}/internal/${service}/${method}`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      authorization: "Bearer match." + config.tokens.match,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function onlyCounts(send, config, user_id) {
  const response = await call(send, config, "contact", "pendingIntroductions", {
    user_ids: [user_id],
  });
  return (
    response.status === 200 &&
    isDeepStrictEqual(await response.json(), {
      items: [{ user_id, count: 0, with_message: 0, without_message: 0 }],
    })
  );
}

export async function verifyMethods(send, config) {
  const user_id = randomUUID();
  const event_id = randomUUID();
  const reader = { viewer_id: user_id, owner_id: randomUUID(), event_id, pub_no: 1 };
  // 先用同一凭据读取虚构成员的零积压，排除所有方法都返回 401 的假通过。
  if (!(await onlyCounts(send, config, user_id))) return false;
  const restricted = [
    ["contact", "list", { user_id }],
    ["contact", "visibleTo", { viewer_id: user_id, owner_id: reader.owner_id, same_event: true }],
    ["contact", "contactSection", reader],
    ["contact", "contactImage", { ...reader, kind: "wechat", ticket: randomUUID() }],
    ["contact", "qrSettings", { user_id }],
    ["contact", "availableIntroductions", { user_id, event_id, targets: [] }],
    ["material", "texts", { user_id, ids: [randomUUID()] }],
    ["material", "digest", { user_id }],
  ];
  for (const [service, method, input] of restricted) {
    const response = await call(send, config, service, method, input);
    if (response.status !== 401 || !isDeepStrictEqual(await response.json(), { error: "未授权" })) {
      return false;
    }
  }
  return true;
}
