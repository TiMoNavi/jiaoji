import { moduleHost } from "../service-hosts.mjs";
export const expiryHosts = ["agent", "contact", "activity"].map(moduleHost);
import { once } from "node:events";
import { startProcess, stop } from "./processes.mjs";

/** 先让活动服务恢复。其他两组启动时就要向它核实本场结束时间。 */
export async function restartForExpiry(restart, ready) {
  const provider = moduleHost("activity");
  await restart(provider);
  await ready();
  await Promise.all(expiryHosts.filter((host) => host !== provider).map(restart));
  await ready();
}

/** 只跟踪本轮子进程。用相同端口重启，真实验证启动后的首轮清理。 */
export function restartable(start = startProcess, end = stop) {
  const running = new Map();
  const launch = (name, ...args) => {
    const child = start(name, ...args);
    running.set(name, { child, args });
    return child;
  };
  const current = (name) => running.get(name)?.child;
  async function restart(name) {
    const record = running.get(name);
    if (!record || record.child.exitCode !== null || record.child.signalCode !== null)
      throw new Error("应当重启的联调进程未在运行");
    const exit = once(record.child, "exit", { signal: AbortSignal.timeout(15_000) });
    end(record.child);
    await exit;
    launch(name, ...record.args);
  }
  return { launch, current, restart };
}
