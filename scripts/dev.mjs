/**
 * 本机开发：一条命令起全部后端进程和前端（改代码自动重启）。基础设施先用 `pnpm infra:up`。
 * 环境变量读 infra/.env，已经在环境里的优先。只起一部分：`node scripts/dev.mjs event activity`。
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const envFile = `${root}/infra/.env`;
const fromFile = existsSync(envFile)
  ? Object.fromEntries(
      readFileSync(envFile, "utf8")
        .split("\n")
        .map((line) => /^([A-Z0-9_]+)=(.+)$/.exec(line.trim()))
        .filter(Boolean)
        .map((match) => [match[1], match[2]]),
    )
  : {};

const PORTS = {
  api: 4000,
  identity: 4002,
  contact: 4003,
  material: 4004,
  match: 4005,
  agent: 4006,
  profile: 4007,
  event: 4008,
  assistant: 4009,
  activity: 4010,
  file: 4011,
  roster: 4012,
  onboarding: 4013,
  signup: 4014,
  share: 4015,
  notify: 4016,
  gateway: 4200,
};
const url = (name) => `http://127.0.0.1:${PORTS[name]}`;
const services = Object.keys(PORTS).filter((name) => name !== "api" && name !== "gateway");
const env = {
  ...fromFile,
  ...process.env,
  ...Object.fromEntries(services.map((name) => [`${name.toUpperCase()}_SERVICE_URL`, url(name)])),
  TOOL_SERVICE_URLS: ["api", "profile", "event", "activity", "match", "material"]
    .map(url)
    .join(","),
  UPSTREAM_CORE: url("api"),
  ...Object.fromEntries(services.map((name) => [`UPSTREAM_${name.toUpperCase()}`, url(name)])),
  API_ORIGIN: url("gateway"),
  LIBRECHAT_URL: process.env.LIBRECHAT_URL ?? "http://127.0.0.1:3080",
};

// 内部接口的密钥：.env 里有就用，没有就临时生成
const tokens = Object.fromEntries(
  ["api", ...services].map((name) => [
    name,
    env[`SERVICE_TOKEN_${name.toUpperCase()}`] ?? randomBytes(32).toString("hex"),
  ]),
);
env.INTERNAL_CALLER_HASHES = Object.entries(tokens)
  .map(([name, token]) => `${name}:${createHash("sha256").update(token).digest("hex")}`)
  .join(",");

const directory = (name) =>
  name === "api" || name === "gateway" || name === "worker" ? `apps/${name}` : `services/${name}`;
const all = [...Object.keys(PORTS), "worker", "web"];
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : all;
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) throw new Error(`不认识：${unknown.join(", ")}。可选：${all.join(", ")}`);

for (const name of wanted) {
  const web = name === "web";
  const main = name === "api" || name === "gateway" || name === "worker" ? "index" : "main";
  const child = spawn(
    web ? "pnpm" : "node_modules/.bin/tsx",
    web ? ["--filter", "@jiaoji/web", "dev"] : ["watch", `src/${main}.ts`],
    {
      cwd: web ? root : `${root}/${directory(name)}`,
      env: { ...env, SERVICE_TOKEN: tokens[name] },
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  }
  child.on("exit", (code) => process.stdout.write(`[${name}] 退出（${code}）\n`));
}
