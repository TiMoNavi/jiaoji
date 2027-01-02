import { test } from "node:test";
import { EventEmitter } from "node:events";
import { strict as assert } from "node:assert";
import { expiryHosts, restartable, restartForExpiry } from "./restart.mjs";

function example() {
  const actions = [];
  return {
    actions,
    ...restartable(
      (name, directory, main, environment) => {
        actions.push(["launch", name, directory, main, environment.example]);
        return Object.assign(new EventEmitter(), { name, exitCode: null, signalCode: null });
      },
      (child) => {
        actions.push(["stop", child.name]);
        queueMicrotask(() => {
          actions.push(["exited", child.name]);
          child.emit("exit", 0);
        });
      },
    ),
  };
}

test("只重启联调自己创建的进程，等旧端口退出，仍用原配置并跟踪新进程", async () => {
  const runner = example();
  const identity = runner.launch("identity", "other", "account", { example: 7 });
  const old = runner.launch("contact", "here", "main", { example: 9 });
  await runner.restart("contact");
  assert.notEqual(runner.current("contact"), old);
  assert.equal(runner.current("identity"), identity);
  assert.deepEqual(runner.actions.slice(2), [
    ["stop", "contact"],
    ["exited", "contact"],
    ["launch", "contact", "here", "main", 9],
  ]);
});

test("未知服务和意外退出不能冒充主动重启成功", async () => {
  const runner = example();
  await assert.rejects(runner.restart("match"), /进程/);
  runner.launch("agent", "here", "main", {}).exitCode = 1;
  await assert.rejects(runner.restart("agent"), /进程/);
  assert.equal(runner.actions.length, 1);
});

test("过期清理只重启承载原模块的进程", () => {
  assert.deepEqual(expiryHosts, ["agent", "contact", "event"]);
});

test("先等活动服务恢复再启动要读它的过期检查，启动失败不继续", async () => {
  const steps = [];
  const launch = async (name) => {
    steps.push(name);
  };
  await restartForExpiry(launch, async () => {
    steps.push("ready");
  });
  assert.deepEqual(steps, ["event", "ready", "agent", "contact", "ready"]);
  steps.length = 0;
  await assert.rejects(
    restartForExpiry(launch, async () => {
      throw new Error("依赖未就绪");
    }),
    /依赖未就绪/,
  );
  assert.deepEqual(steps, ["event"]);
});

test("活动服务未就绪期间，即使重启命令已返回也不启动下游", async () => {
  const { promise: started, resolve: notify } = Promise.withResolvers();
  const { promise: gate, resolve: open } = Promise.withResolvers();
  const steps = [];
  const work = restartForExpiry(
    async (name) => {
      steps.push(name);
    },
    async () => {
      notify();
      await gate;
    },
  );
  await started;
  await Promise.resolve();
  assert.deepEqual(steps, ["event"]);
  open();
  await work;
  assert.deepEqual(steps, ["event", "agent", "contact"]);
});
