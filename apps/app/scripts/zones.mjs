/** 各个 Next 进程独立构建，对外只需访问应用端口。 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const mode = process.argv[2];
if (!["dev", "start"].includes(mode)) throw new Error("请选择 dev 或 start");
const previews =
  mode === "dev" &&
  process.env.NODE_ENV !== "production" &&
  process.env.JIAOJI_ENABLE_PREVIEW === "1";
const zones = [
  ["site", process.env.SITE_PORT ?? "3101"],
  ...(previews ? [["devtools", process.env.DEVTOOLS_PORT ?? "3102"]] : []),
  ["app", process.env.APP_PORT ?? "3000"],
];
const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) if (child.exitCode === null && !child.killed) child.kill("SIGTERM");
}

function start(name, port) {
  const dir = new URL(`../../${name}/`, import.meta.url);
  const binary = createRequire(new URL("package.json", dir)).resolve("next/dist/bin/next");
  const host = name === "app" ? (process.env.APP_HOST ?? "127.0.0.1") : "127.0.0.1";
  const child = spawn(process.execPath, [binary, mode, "--hostname", host, "--port", port], {
    cwd: fileURLToPath(dir),
    stdio: "inherit",
  });
  children.push(child);
  child.on("error", (error) => {
    console.error(`${name} 启动失败，请确认该应用已安装依赖。`, error.message);
    stop(1);
  });
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`${name} 已退出，请检查端口 ${port} 或构建结果。`);
    stop(code || 1);
  });
}
for (const [name, port] of zones) start(name, port);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
