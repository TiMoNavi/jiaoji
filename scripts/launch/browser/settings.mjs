import { existsSync, lstatSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export class LaunchError extends Error {}

export function insist(condition, message) {
  if (!condition) throw new LaunchError(message);
}

function localEndpoint(value, pathname = "/") {
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  insist(
    local &&
      url.protocol === "http:" &&
      url.port &&
      url.pathname === pathname &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    "请检查本机站点、登录和文件服务的回环地址及端口",
  );
  return pathname === "/" ? url.origin : url.origin + pathname;
}

export function siteUrl(config, path) {
  const url = new URL(path, config.origin);
  insist(
    url.origin === config.origin && !url.username && !url.password && url.protocol === "http:",
    "只能打开本次演练的站内地址",
  );
  return url;
}

function outsideRepository(directory) {
  let current = directory;
  while (!existsSync(current)) {
    insist(current !== dirname(current), "LAUNCH_DIR 所在磁盘不可用");
    current = dirname(current);
  }
  // 兼顾工作树的 .git 文件、仓外目录指向仓内的联接点。
  for (let root = realpathSync(current); ; root = dirname(root)) {
    insist(!existsSync(join(root, ".git")), "LAUNCH_DIR 请使用仓库外的专用目录");
    if (root === dirname(root)) return;
  }
}

function outputFolder(path) {
  insist(
    isAbsolute(path) && resolve(path) !== dirname(resolve(path)),
    "LAUNCH_DIR 请填写仓库外的专用目录绝对路径",
  );
  outsideRepository(resolve(path));
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const folder = realpathSync(path);
  for (const part of ["shots", "downloads"]) {
    const target = join(folder, part);
    mkdirSync(target, { recursive: true, mode: 0o700 });
    insist(lstatSync(target).isDirectory(), "截图和下载必须保存在本次演练目录下");
  }
  return folder;
}

export function outputFile(directory, name) {
  insist(/^[\p{L}\p{N}][\p{L}\p{N}_. -]*\.[a-z0-9]+$/iu.test(name), "请使用没有子目录的文件名");
  const path = join(directory, name);
  const stored = lstatSync(path, { throwIfNoEntry: false });
  insist(!stored || (stored.isFile() && stored.nlink === 1), "不可用链接替代演练文件");
  return path;
}

export function configuration(env) {
  const origin = localEndpoint(env.LAUNCH_ORIGIN ?? "http://127.0.0.1:23546");
  const oidc = localEndpoint(env.LAUNCH_OIDC ?? "http://localhost:24000/oidc/auth", "/oidc/auth");
  const storage = localEndpoint(env.LAUNCH_STORAGE ?? "http://127.0.0.1:23545");
  const width = Number(env.LAUNCH_WIDTH ?? 390);
  insist([390, 1440].includes(width), "LAUNCH_WIDTH 可选 390 或 1440");
  const chrome = env.LAUNCH_CHROME ?? "";
  insist(
    isAbsolute(chrome) && existsSync(chrome) && statSync(chrome).isFile(),
    "LAUNCH_CHROME 请填写本机浏览器可执行文件的绝对路径",
  );
  return {
    origin,
    oidc,
    storage,
    chrome,
    folder: outputFolder(env.LAUNCH_DIR ?? ""),
    python: env.LAUNCH_QR_PYTHON || "python",
    viewport: { width, height: width === 390 ? 844 : 900 },
    ai: env.LAUNCH_PAID === "confirmed",
    silenceReady: env.LAUNCH_SILENCE_READY === "1",
  };
}
