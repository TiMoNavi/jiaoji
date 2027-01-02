import { alerts } from "./alerts.mjs";
import { backup, restore } from "./backup.mjs";
import { externalFolder, messageOf, repeat, requireThat } from "./local.mjs";
import { monitor } from "./monitor.mjs";
import { runRouter, status, switchRelease } from "./release.mjs";

async function main([command, ...args]) {
  const actions = {
    backup: [0, 1, (home, seconds) => repeat(seconds, () => backup(home))],
    restore: [1, 1, restore],
    monitor: [0, 1, monitor],
    alerts: [0, 1, alerts],
    serve: [1, 1, runRouter],
    publish: [2, 2, (home, version, port) => switchRelease(home, "publish", version, port)],
    rollback: [0, 0, (home) => switchRelease(home, "rollback")],
    status: [0, 0, status],
  };
  requireThat(Object.hasOwn(actions, command), "请使用 " + Object.keys(actions).join("、") + "。");
  const [min, max, action] = actions[command];
  requireThat(
    args.length >= min && args.length <= max,
    "参数数量不对，请查阅 docs/launch/operations.md。",
  );
  const home = await externalFolder("OPS_HOME", true);
  await action(home, ...args);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(messageOf(error));
  process.exitCode = 1;
}
