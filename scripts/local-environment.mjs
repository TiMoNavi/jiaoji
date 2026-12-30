import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { SERVICE_HOSTS, SERVICE_PORTS, serviceAddresses } from "./service-hosts.mjs";

const compose = readFileSync(new URL("../infra/compose.yaml", import.meta.url), "utf8").replaceAll(
  "\r",
  "",
);
const system =
  /^(?:PATH|PATHext|ComSpec|SYSTEMROOT|WINDIR|TMP|TEMP|TMPDIR|LOCALAPPDATA|APPDATA|HOME|USERPROFILE|LANG|LC_ALL|TZ|NODE_ENV|CI|PNPM_HOME|TERM|COLOR|FORCE_COLOR)$/i;

// 宿主机开发也逐进程分发设置，不能把整份开发配置传给每一个进程。
function selected(env, name) {
  const section = compose.split("\n  " + name + ":\n")[1]?.split(/^ {2}[\w-]+:/m)[0] ?? "";
  const allowed = new Set(Array.from(section.matchAll(/^ {6}([A-Z][A-Z0-9_]+):/gm), (m) => m[1]));
  if (name === "worker") {
    allowed.add("DATABASE_URL");
    allowed.add("REDIS_URL");
  }
  if (name === "web") allowed.add("PORT");
  if (name === "event") allowed.add("JIAOJI_WINDOW_ALLOWLIST");
  allowed.add(name.toUpperCase() + "_PORT");
  return Object.fromEntries(
    Object.entries(env).filter(
      ([k]) => system.test(k) || allowed.has(k) || (name === "web" && k.startsWith("NEXT_PUBLIC_")),
    ),
  );
}

function databaseFor(env, name) {
  const key = name.toUpperCase();
  const override = env["APP_" + key + "_DATABASE_URL"];
  const password = env["DB_PASSWORD_" + key];
  const login = "jiaoji_" + name + "_app";
  const source = override || env.DATABASE_URL;
  if (!source) throw new Error("请先配置数据库连接");
  const url = new URL(source);
  if (!override) {
    if (!password)
      throw new Error("缺少 DB_PASSWORD_" + key + "，请运行 sh infra/gen-env.sh 和数据库角色脚本");
    url.username = login;
    url.password = password;
  }
  if (url.username !== login) throw new Error("请为 " + name + " 使用独立数据库账号 " + login);
  return url.href;
}

export function createLocalEnvironment(env) {
  const tokens = Object.fromEntries(
    ["api", ...SERVICE_HOSTS].map((name) => [
      name,
      env["SERVICE_TOKEN_" + name.toUpperCase()] || randomBytes(32).toString("hex"),
    ]),
  );
  const hashes = Object.entries(tokens)
    .map(([name, token]) => name + ":" + createHash("sha256").update(token).digest("hex"))
    .join(",");
  const ports = Object.fromEntries(
    SERVICE_HOSTS.map((name) => [name, env[name.toUpperCase() + "_PORT"] || SERVICE_PORTS[name]]),
  );
  return (name) => {
    const out = selected(env, name);
    if (name === "web")
      return { ...out, API_ORIGIN: "http://127.0.0.1:" + (env.GATEWAY_PORT || 4200) };
    if (name === "worker") return out;
    if (SERVICE_HOSTS.includes(name)) out.DATABASE_URL = databaseFor(env, name);
    if (name === "api" && env.GATEWAY_PORT) out.GATEWAY_PORT = env.GATEWAY_PORT;
    if (name === "agent") out.LIBRECHAT_URL ||= "http://127.0.0.1:3080";
    return {
      ...out,
      ...serviceAddresses(name, ports),
      SERVICE_TOKEN: tokens[name],
      INTERNAL_CALLER_HASHES: hashes,
    };
  };
}
