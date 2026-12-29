import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const entry = fileURLToPath(new URL("./typescript-entry.mjs", import.meta.url));
const windows = process.platform === "win32";
const children = new Set();

function launchOptions(directory, env) {
  const { PATH, HOME, SystemRoot, TEMP, TMP } = process.env;
  return {
    cwd: join(root, directory),
    env: { PATH, HOME, ...(windows ? { SystemRoot, TEMP, TMP } : {}), ...env },
    windowsHide: true,
  };
}

export function runPreparation(directory, script, url) {
  const result = spawnSync(process.execPath, ["--import", "tsx", script], {
    ...launchOptions(directory, { DATABASE_URL: url }),
    stdio:
      process.env.E2E_MERGE === "1" || process.env.E2E_MERGE_UPGRADE === "1" ? "ignore" : "inherit",
  });
  if (result.error) throw new Error("无法启动本机准备脚本 " + script);
  if (result.status !== 0) throw new Error(`${script} 失败`);
}

/** 直接启动 Node，避免留下额外的命令解释器或 tsx CLI 进程。 */
export function startProcess(name, directory, script, env) {
  const child = spawn(process.execPath, ["--import", "tsx", entry, script], {
    ...launchOptions(directory, env),
    stdio: ["ignore", "pipe", "pipe"],
    detached: !windows,
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => process.stdout.write(`  [${name}] ${chunk}`));
  }
  children.add(child);
  child.once("exit", () => children.delete(child));
  child.once("error", (error) => {
    if (!child.pid) children.delete(child);
    console.error(`[${name}] 子进程错误（${error.code ?? "未知原因"}）`);
  });
  return child;
}

export function stop(child) {
  if (!children.has(child) || !child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  try {
    // Windows 不支持负进程号，使用本次创建的进程句柄。Unix 仍向整个独立进程组发送信号。
    if (windows) child.kill("SIGTERM");
    else process.kill(-child.pid, "SIGTERM");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

export function stopAll() {
  for (const child of children) stop(child);
}
