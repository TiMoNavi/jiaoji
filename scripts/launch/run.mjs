/**
 * node scripts/launch/run.mjs publish apply
 * 按具名导出的步骤顺序执行。重开时复用 LAUNCH_DIR 的演练记录，浏览器则重新登录。
 */
import { readdir } from "node:fs/promises";
import { chromium } from "playwright";
import { picture, scan } from "./browser/media.mjs";
import { failureImage, records } from "./browser/records.mjs";
import { roles } from "./browser/roles.mjs";
import { configuration, insist, LaunchError } from "./browser/settings.mjs";

async function steps(requested) {
  insist(requested.length, "请在命令末尾指定步骤名，例如 publish apply");
  const directory = new URL("./journeys/", import.meta.url);
  const registry = new Map();
  const files = (await readdir(directory)).filter((name) => /^0[1-8]\.mjs$/.test(name)).sort();
  for (const file of files) {
    const journey = await import(new URL(file, directory));
    for (const [name, action] of Object.entries(journey)) {
      if (name === "default" || typeof action !== "function") continue;
      insist(!registry.has(name), "走查入口里的步骤名不能重复");
      registry.set(name, action);
    }
  }
  return requested.map((name) => {
    insist(registry.has(name), "请核对步骤名，可选 " + [...registry.keys()].join("、"));
    return { name, action: registry.get(name) };
  });
}

function report(error, step) {
  // Playwright 的完整异常和断言可能附带回调参数、剪贴板内容或网页个人资料。
  const stack = String(error?.stack ?? "").replaceAll("\\", "/");
  const frames = stack
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .flatMap((line) => line.match(/scripts\/launch\/[\w./-]+\.mjs:\d+:\d+/g) ?? []);
  const action = error?.message?.match(/^(?:locator|page|browserType|apiRequestContext)\.\w+/)?.[0];
  const role = stack.match(/\bgetByRole\(['"]([a-z]+)['"]/)?.[1];
  const target = role
    ? "getByRole(" + role + ")"
    : stack.match(/\b(?:getByPlaceholder|getByText|getByLabel|locator)(?=\()/)?.[0];
  const kind =
    error instanceof LaunchError
      ? error.message
      : error?.name === "TimeoutError"
        ? "等待超时"
        : "执行失败";
  console.error([step, kind, action, target, ...frames.slice(0, 4)].filter(Boolean).join(" "));
  process.exitCode = 1;
}

async function run(browser, config, entries, plan) {
  const { c, current } = roles(browser, config, entries);
  c.scan = (path) => scan(config, c.file, path);
  c.picture = async (role) => picture((await c.page(role)).context(), c.file, role);
  for (const { name, action } of plan) {
    entries.step = name;
    try {
      if (name === "silence")
        insist(c.ai && c.state.silenceReady, "暂停本机对话依赖并核准费用后，才能运行 silence");
      await action(c);
      await c.save();
    } catch (error) {
      report(error, name);
      try {
        await failureImage(config, current(), name);
      } catch (captureError) {
        report(captureError, "未能保存失败页面");
      }
      return;
    }
  }
}

async function main() {
  const plan = await steps(process.argv.slice(2));
  const config = configuration(process.env);
  const entries = records(config);
  await entries.save();
  const browser = await chromium.launch({
    headless: true,
    executablePath: config.chrome,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });
  try {
    await run(browser, config, entries, plan);
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (error) {
  report(error, "网页走查");
}
