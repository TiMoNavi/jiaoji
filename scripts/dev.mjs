/**
 * 本机开发：一条命令起全部后端进程和前端（改代码自动重启）。基础设施先用 `pnpm infra:up`。
 * 环境变量读 infra/.env，已经在环境里的优先。只起一部分：`node scripts/dev.mjs event identity`。
 */
import { spawn } from "node:child_process";
import { createLocalEnvironment } from "./local-environment.mjs";
import { SERVICE_HOSTS } from "./service-hosts.mjs";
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

const environment = createLocalEnvironment({ ...fromFile, ...process.env });
const directory = (name) =>
  name === "api" || name === "worker" ? "apps/" + name : "services/" + name;
const all = ["api", ...SERVICE_HOSTS, "worker", "web"];
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : all;
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) throw new Error(`不认识：${unknown.join(", ")}。可选：${all.join(", ")}`);

for (const name of wanted) {
  const web = name === "web";
  const main = name === "api" || name === "worker" ? "index" : "main";
  const child = spawn(
    web ? "pnpm" : "node_modules/.bin/tsx",
    web ? ["--filter", "@jiaoji/web", "dev"] : ["watch", `src/${main}.ts`],
    {
      cwd: web ? root : `${root}/${directory(name)}`,
      env: environment(name),
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  }
  child.on("exit", (code) => process.stdout.write(`[${name}] 退出（${code}）\n`));
}
