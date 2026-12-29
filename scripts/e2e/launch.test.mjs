import { test } from "node:test";
import { ok, equal } from "node:assert/strict";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runPreparation, startProcess, stop, stopAll } from "./processes.mjs";

const fixture = "../../scripts/e2e/fixtures/fake-service/src/main.ts";

function probe(script, env, args = []) {
  const entry = fileURLToPath(new URL(script, import.meta.url));
  const result = spawnSync(process.execPath, [entry, ...args], {
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      E2E_DATABASE_URL: "postgres://127.0.0.1/test_e2e",
      E2E_REDIS_URL: "redis://127.0.0.1/9",
      TEST_ONBOARDING_PORT: "24113",
      TEST_NOTIFY_PORT: "24116",
      ...env,
    },
    windowsHide: true,
    timeout: 20000,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  return result;
}

for (const mode of ["single", "split"]) {
  test(mode + "：仅记录服务变量，覆盖本机端口和库的选择", () => {
    const env = { E2E_SPLIT_DATABASES: mode === "split" ? "1" : "0" };
    const result = probe("./fixtures/assembly.mjs", env, [mode]);
    equal(result.status, 0, "服务装配不匹配");
  });
}

test("联调端口整体平移，单独指定的服务仍使用指定值", () => {
  const result = probe("./fixtures/assembly.mjs", { E2E_PORT_BASE: "19400" }, ["single", "move"]);
  equal(result.status, 0, "联调端口未按新基准装配");
});

test("拒绝指向开发库，进场与通知服务不能使用无效或重复的端口", () => {
  const cases = [
    [{ E2E_DATABASE_URL: "postgres://127.0.0.1/dev" }, "库名要带 e2e"],
    [{ TEST_NOTIFY_PORT: "600000" }, "必须是 1 到 65535"],
    [{ TEST_NOTIFY_PORT: "24113" }, "和其他联调端口冲突"],
    [{ E2E_PORT_BASE: "65500" }, "联调基准端口"],
    [{ E2E_PORT_BASE: "bad" }, "联调基准端口"],
    [{ E2E_PORT_BASE: "24108" }, "和其他联调端口冲突"],
    [{ TEST_ONBOARDING_PORT: "70000" }, "必须是 1 到 65535"],
    [{ TEST_ONBOARDING_PORT: "14200" }, "和其他联调端口冲突"],
  ];
  for (const [values, reason] of cases) {
    const result = probe("./config.mjs", values);
    equal(result.status, 1);
    ok(result.stderr.includes(reason));
  }
});

test("迁移启动方式可直接运行本地 TypeScript 脚本", () => {
  runPreparation("packages/db", fixture, "test-only");
});

async function ready(child) {
  const [line] = await once(child.stdout, "data", { signal: AbortSignal.timeout(30000) });
  equal(line.toString().trim(), "ready");
}

async function stopAndWait(child, shutdown) {
  const exit = once(child, "exit", { signal: AbortSignal.timeout(10000) });
  shutdown();
  await exit;
}

test("正斜线路径、终止单服务和统一回收只作用于本轮创建的进程", async (t) => {
  const foreign = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
    windowsHide: true,
  });
  t.after(() => foreign.kill());
  t.after(stopAll);
  const original = process.env.E2E_PARENT_ONLY;
  process.env.E2E_PARENT_ONLY = "1";
  t.after(() => {
    if (original === undefined) delete process.env.E2E_PARENT_ONLY;
    else process.env.E2E_PARENT_ONLY = original;
  });
  const first = startProcess("first", "services/onboarding", fixture, {});
  await ready(first);
  const second = startProcess("second", "apps/api", fixture, {});
  await ready(second);
  stop(foreign);
  await stopAndWait(first, () => stop(first));
  ok(second.exitCode === null && second.signalCode === null);
  stop(first);
  await stopAndWait(second, stopAll);
  stopAll();
  ok(!foreign.killed && foreign.exitCode === null && foreign.signalCode === null);
});
