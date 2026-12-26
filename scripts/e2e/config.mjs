import { createHash, randomBytes } from "node:crypto";

export const databaseUrl = process.env.E2E_DATABASE_URL;
const redisUrl = process.env.E2E_REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error("需要 E2E_DATABASE_URL 和 E2E_REDIS_URL");
if (!new URL(databaseUrl).pathname.includes("e2e")) {
  throw new Error("E2E_DATABASE_URL 的库名要带 e2e，避免对开发库动手");
}

export const origin = process.env.E2E_ORIGIN ?? "http://localhost:3000";
export const ports = {
  core: 14000,
  identity: 14002,
  contact: 14003,
  material: 14004,
  match: 14005,
  agent: 14006,
  profile: 14007,
  event: 14008,
  assistant: 14009,
  activity: 14010,
  file: 14011,
  roster: 14012,
  onboarding: Number(process.env.TEST_ONBOARDING_PORT || 14013),
  signup: 14014,
  share: 14015,
  notify: Number(process.env.TEST_NOTIFY_PORT || 14016),
  gateway: 14200,
  oidc: 14400,
};
if (!Number.isInteger(ports.onboarding) || ports.onboarding < 1 || ports.onboarding > 65535) {
  throw new Error("TEST_ONBOARDING_PORT 必须是 1 到 65535 之间的整数");
}
if (!Number.isInteger(ports.notify) || ports.notify < 1 || ports.notify > 65535) {
  throw new Error("TEST_NOTIFY_PORT 必须是 1 到 65535 之间的整数");
}
if (new Set(Object.values(ports)).size !== Object.keys(ports).length) {
  throw new Error("TEST_ONBOARDING_PORT 或 TEST_NOTIFY_PORT 和其他联调端口冲突");
}
export const gateway = `http://127.0.0.1:${ports.gateway}`;
export const secret = () => randomBytes(32).toString("hex");
export const shared = {
  REDIS_URL: redisUrl,
  AUTH_PUBLIC_ORIGIN: origin,
  EVENT_CONSUMERS_ENABLED: "1",
};
// 和 compose 一样：每个进程拿到全部服务的地址
for (const [name, port] of Object.entries(ports)) {
  if (name === "core" || name === "gateway" || name === "oidc") continue;
  shared[`${name.toUpperCase()}_SERVICE_URL`] = `http://127.0.0.1:${port}`;
}
// 和 gen-env.sh 一样：每个服务一个密钥，各家拿到的是哈希
export const tokens = Object.fromEntries(
  Object.keys(ports).map((name) => [name === "core" ? "api" : name, secret()]),
);
shared.INTERNAL_CALLER_HASHES = Object.entries(tokens)
  .map(([name, token]) => `${name}:${createHash("sha256").update(token).digest("hex")}`)
  .join(",");
shared.TOOL_SERVICE_URLS = ["core", "profile", "event", "activity", "match", "material"]
  .map((name) => `http://127.0.0.1:${ports[name]}`)
  .join(",");
export const contactKey = secret();
export const client = { id: "jiaoji-e2e", secret: secret() };

export const split = process.env.E2E_SPLIT_DATABASES === "1";
export const serviceNames = [
  "identity",
  "event",
  "material",
  "contact",
  "profile",
  "agent",
  "assistant",
  "activity",
  "file",
  "roster",
  "onboarding",
  "signup",
  "notify",
];
/** 某个服务的库：共用时就是那一个，分库时库名加服务名 */
export const databaseOf = (name) => {
  if (!split || !serviceNames.includes(name)) return databaseUrl;
  const url = new URL(databaseUrl);
  url.pathname = `${url.pathname}_${name}`;
  return url.href;
};
export const databases = [...new Set(["core", ...serviceNames].map(databaseOf))];

/** 拆出去的服务各用一个只能碰自己表的登录账号 */
const serviceLogin = (role) => {
  const password = secret();
  const username = `${role}_e2e`;
  const at = databaseOf(role.replace("jiaoji_", ""));
  const url = Object.assign(new URL(at), { username, password }).href;
  return { role, username, password, url };
};
export const logins = {
  contact: serviceLogin("jiaoji_contact"),
  material: serviceLogin("jiaoji_material"),
  agent: serviceLogin("jiaoji_agent"),
  assistant: serviceLogin("jiaoji_assistant"),
  profile: serviceLogin("jiaoji_profile"),
  identity: serviceLogin("jiaoji_identity"),
  event: serviceLogin("jiaoji_event"),
  activity: serviceLogin("jiaoji_activity"),
  file: serviceLogin("jiaoji_file"),
  roster: serviceLogin("jiaoji_roster"),
  onboarding: serviceLogin("jiaoji_onboarding"),
  signup: serviceLogin("jiaoji_signup"),
  notify: serviceLogin("jiaoji_notify"),
};
export const mcpKey = secret();
