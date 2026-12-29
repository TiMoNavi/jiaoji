/**
 * 进程运行时的公共部分：结构化日志、请求号、平滑退出。
 * 日志一行一个 JSON，写到标准输出，收集和检索交给部署环境。
 */
import { AsyncLocalStorage } from "node:async_hooks";

const requests = new AsyncLocalStorage<string>();

/** 这个请求处理过程中发出的内部调用和日志都带上同一个请求号 */
export function withRequestId<T>(id: string, run: () => T): T {
  return requests.run(id, run);
}

export function currentRequestId() {
  return requests.getStore();
}

/** 入口和业务应用记录相同的路径占位符，不能把邀请码写进任何一层日志。 */
export function requestLogPath(pathname: string) {
  return pathname.replace(/^\/api\/invites\/[^/]+/, "/api/invites/:code");
}

export type LogLevel = "info" | "warn" | "error";

export function log(level: LogLevel, message: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify(
    {
      time: new Date().toISOString(),
      level,
      message,
      request_id: currentRequestId(),
      ...fields,
    },
    (_key, value: unknown) =>
      value instanceof Error
        ? { name: value.name, message: value.message, stack: value.stack, cause: value.cause }
        : value,
  );
  (level === "info" ? process.stdout : process.stderr).write(`${line}\n`);
}

/** 超过这个时间还没收尾就强制退出，要小于编排器给的宽限期（Docker 默认 10 秒） */
const SHUTDOWN_DEADLINE_MS = 9_000;
const closers: Array<() => unknown> = [];
let listening = false;

/**
 * 收到停止信号时按登记的顺序收尾：先停止接新请求和新任务，再关连接。
 */
export function onShutdown(close: () => unknown) {
  closers.push(close);
  if (listening) return;
  listening = true;
  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      void shutdown(signal);
    });
  }
}

async function shutdown(signal: string) {
  log("info", "开始退出", { signal });
  setTimeout(() => {
    log("error", "收尾超时，强制退出");
    process.exit(1);
  }, SHUTDOWN_DEADLINE_MS).unref();
  let failed = false;
  for (const close of closers) {
    try {
      await close();
    } catch (error) {
      failed = true;
      log("error", "收尾出错", { error });
    }
  }
  process.exit(failed ? 1 : 0);
}
