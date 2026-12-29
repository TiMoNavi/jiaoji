import { SERVICE_HOSTS, SERVICE_GROUPS, moduleHost } from "../service-hosts.mjs";
import { ports } from "./ports.mjs";
import { createHash, randomBytes } from "node:crypto";

export const databaseUrl = process.env.E2E_DATABASE_URL;
const redisUrl = process.env.E2E_REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error("需要 E2E_DATABASE_URL 和 E2E_REDIS_URL");
if (!URL.canParse(databaseUrl) || !new URL(databaseUrl).pathname.includes("e2e")) {
  throw new Error("E2E_DATABASE_URL 的库名要带 e2e，避免对开发库动手");
}

export const origin = process.env.E2E_ORIGIN ?? "http://localhost:3000";
export { ports };
export const gateway = `http://127.0.0.1:${ports.gateway}`;
export const secret = () => randomBytes(32).toString("hex");
export const shared = {
  REDIS_URL: redisUrl,
  AUTH_PUBLIC_ORIGIN: origin,
  EVENT_CONSUMERS_ENABLED: "1",
};
// 和 gen-env.sh 一样：每个服务一个密钥，各家拿到的是哈希
export const tokens = Object.fromEntries(["api", ...SERVICE_HOSTS].map((name) => [name, secret()]));
shared.INTERNAL_CALLER_HASHES = Object.entries(tokens)
  .map(([name, token]) => `${name}:${createHash("sha256").update(token).digest("hex")}`)
  .join(",");
export const contactKey = secret();
export const client = { id: "jiaoji-e2e", secret: secret() };

export const split = process.env.E2E_SPLIT_DATABASES === "1";
export const serviceNames = SERVICE_HOSTS;
const modules = Object.values(SERVICE_GROUPS).flat();
/** 某个服务的库：共用时就是那一个，分库时库名加服务名 */
export const databaseOf = (name) => {
  if (!split || !modules.includes(name)) return databaseUrl;
  const url = new URL(databaseUrl);
  url.pathname = `${url.pathname}_${moduleHost(name)}`;
  return url.href;
};
export const databases = [...new Set(["core", ...serviceNames].map(databaseOf))];

/** 拆出去的服务各用一个只能碰自己表的登录账号 */
const suffix = process.env.E2E_MERGE === "1" ? "_" + secret().slice(0, 10) : "";
const serviceLogin = (host) => {
  const role = "jiaoji_" + host + (SERVICE_GROUPS[host].length > 1 ? "_host" : "");
  const password = secret();
  const username = "jiaoji_" + host + "_e2e" + suffix;
  const at = databaseOf(host);
  const url = Object.assign(new URL(at), { username, password }).href;
  return { role, username, password, url };
};
export const logins = Object.fromEntries(serviceNames.map((name) => [name, serviceLogin(name)]));
export const mcpKey = secret();
