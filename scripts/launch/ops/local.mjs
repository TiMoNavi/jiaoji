import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// 库、桶和系统错误可能带上网址、对象名或账号。只有本地固定文案可以出现在控制台。
class OperationError extends Error {}

export function requireThat(condition, message) {
  if (!condition) throw new OperationError(message);
}

export function messageOf(error) {
  return error instanceof OperationError ? error.message : "操作失败，请检查目录权限和本机配置。";
}

export async function attempt(message, work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof OperationError) throw error;
    throw new OperationError(message);
  }
}

export function setting(name) {
  requireThat(process.env[name], "请设置 " + name + "。");
  return process.env[name];
}

export function integer(value, max = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  requireThat(/^[1-9]\d*$/.test(value) && number <= max, "请检查正整数参数和取值范围。");
  return number;
}

export function loopback(value, protocols = ["http:"]) {
  const url = new URL(value);
  requireThat(
    protocols.includes(url.protocol) &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.search &&
      !url.hash &&
      (url.protocol !== "http:" || (!url.username && !url.password)),
    "只允许本机回环地址，不能带查询参数或片段。",
  );
  return url;
}

function inside(root, path) {
  const delta = relative(root, path);
  return !isAbsolute(delta) && delta !== ".." && !delta.startsWith(".." + sep);
}

export async function externalFolder(name, create = false) {
  const path = setting(name);
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const allowed = (base, target) =>
    requireThat(!inside(base, target) && !inside(target, base), name + " 不能与仓库重叠。");
  requireThat(
    isAbsolute(path) && dirname(path) !== path && !/^[\\/]{2}/.test(path),
    name + " 须为独立的本机绝对目录。",
  );
  allowed(repo, resolve(path));
  if (create) await mkdir(path, { recursive: true, mode: 0o700 });
  const actual = await realpath(path);
  allowed(await realpath(repo), actual);
  return actual;
}

export function writeNew(path, body) {
  return writeFile(path, body, { flag: "wx", mode: 0o600, flush: true });
}

export async function writeState(home, name, data) {
  const path = join(home, name);
  const temporary = path + "." + randomUUID() + ".tmp";
  await writeNew(temporary, JSON.stringify(data));
  await rename(temporary, path);
}

export async function readState(home, name) {
  try {
    return JSON.parse(await readFile(join(home, name), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new OperationError("本机记录无法读取，请核对目录和上次操作。");
  }
}

export async function exclusive(home, name, work) {
  const path = join(home, name + ".lock");
  await attempt("操作已在进行或锁文件不可写，请先核对本机进程。", () =>
    writeNew(path, String(process.pid)),
  );
  try {
    return await work();
  } finally {
    await unlink(path);
  }
}

export async function repeat(seconds, work) {
  const delay = seconds === undefined ? 0 : integer(seconds, 2_147_483) * 1000;
  do {
    try {
      await work();
    } catch (error) {
      if (!delay) throw error;
      console.error(messageOf(error));
    }
    if (delay) await pause(delay);
  } while (delay);
}
