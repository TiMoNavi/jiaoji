/**
 * 各服务进程的启动方式：加就绪检查、监听、平滑退出。
 */
import { serve } from "@hono/node-server";
import { createDb } from "@jiaoji/db";
import { log, onShutdown } from "@jiaoji/service-kit";
import type { Hono } from "hono";
import { Redis } from "ioredis";

const CHECK_TIMEOUT_MS = 2_000;
/** 长连接（对话的流式回复）最多再等这么久 */
const DRAIN_MS = 6_000;

export interface ServeOptions {
  app: Hono;
  name: string;
  port: number;
  host?: string;
  /** 填了就在 /readyz 里检查 */
  databaseUrl?: string;
  redisUrl?: string;
}

export type Check = () => Promise<unknown>;

/** 任何一项失败就回 503，并说明是哪一项；不回错误细节 */
export function addReadiness(app: Hono, checks: Record<string, Check>) {
  app.get("/readyz", async (c) => {
    const failed: string[] = [];
    await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        let timer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            check(),
            new Promise((_resolve, reject) => {
              timer = setTimeout(() => reject(new Error("超时")), CHECK_TIMEOUT_MS);
            }),
          ]);
        } catch (error) {
          failed.push(name);
          log("warn", "就绪检查失败", { check: name, error });
        } finally {
          clearTimeout(timer);
        }
      }),
    );
    return c.json({ ok: failed.length === 0, failed }, failed.length === 0 ? 200 : 503);
  });
}

export function serveService({ app, name, port, host, databaseUrl, redisUrl }: ServeOptions) {
  const checks: Record<string, Check> = {};
  const probes: Array<() => unknown> = [];
  if (databaseUrl) {
    const { client } = createDb(databaseUrl);
    checks.database = async () => await client`select 1`;
    probes.push(() => client.end({ timeout: 1 }));
  }
  if (redisUrl) {
    const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
    redis.on("error", () => {});
    checks.redis = () => redis.ping();
    probes.push(() => redis.disconnect());
  }
  addReadiness(app, checks);

  const server = serve({ fetch: app.fetch, port, hostname: host ?? "127.0.0.1" }, (info) => {
    log("info", `${name} 已启动`, { port: info.port });
  });
  onShutdown(
    () =>
      new Promise<void>((resolve) => {
        const force = setTimeout(() => {
          if ("closeAllConnections" in server) server.closeAllConnections();
        }, DRAIN_MS);
        server.close(() => {
          clearTimeout(force);
          resolve();
        });
        if ("closeIdleConnections" in server) server.closeIdleConnections();
      }),
  );
  for (const close of probes) onShutdown(close);
}
