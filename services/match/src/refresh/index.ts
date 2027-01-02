import { randomUUID } from "node:crypto";
import { Uuid } from "@jiaoji/schema";
import { runLoop } from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import { z } from "zod";
import { claim, retry, save } from "./jobs";
import { checkResult, encode, type RefreshCompute } from "./payload";
import * as triggers from "./triggers";

export type { RefreshCompute, RefreshResult } from "./payload";

interface Options {
  /** 默认供线上共用。测试可以隔离同一 Redis 库中的队列。 */
  scope?: string;
  timeoutMs?: number;
}

function redisCommands(redis: Redis, clock: () => Date, scope?: string) {
  const base = scope ? `match:refresh:v1:${Uuid.parse(scope)}` : "match:refresh:v1";
  return async (script: string, ...args: string[]) => {
    const now = z.int().nonnegative().parse(+clock());
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        redis.eval(script, 1, base, now, ...args),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Redis 超时")), 2500);
        }),
      ]);
    } catch {
      throw new Error("推荐缓存暂不可用，请稍后重试");
    } finally {
      clearTimeout(timer);
    }
  };
}

type Command = ReturnType<typeof redisCommands>;

async function calculate(
  compute: RefreshCompute,
  event: string,
  viewer: string,
  timeout: number,
  stopping?: AbortSignal,
) {
  const deadline = AbortSignal.timeout(timeout);
  const signal = stopping ? AbortSignal.any([deadline, stopping]) : deadline;
  signal.throwIfAborted();
  let remove: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    const interrupt = () => reject(new Error("推荐预计算已取消"));
    signal.addEventListener("abort", interrupt, { once: true });
    remove = () => signal.removeEventListener("abort", interrupt);
  });
  try {
    return await Promise.race([interrupted, compute(event, viewer, signal)]);
  } finally {
    remove();
  }
}

function polling(run: Command, compute: RefreshCompute, timeout: number) {
  const poll = async (stopping?: AbortSignal) => {
    const token = randomUUID();
    const task = await run(claim, token);
    if (task === null) return 0;
    if (Array.isArray(task) && task.length === 0) return 1;
    const [e, v, epoch] = z.tuple([Uuid, Uuid, z.union([Uuid, z.literal("")])]).parse(task);
    try {
      const data = await calculate(compute, e, v, timeout, stopping);
      await run(save, e, v, token, epoch, ...encode(e, v, data));
    } catch {
      await run(retry, e, v, token);
      if (stopping?.aborted) return 0;
      throw new Error("推荐预计算失败，稍后重试");
    }
    return 1;
  };
  function start() {
    const controller = new AbortController();
    const stop = runLoop("推荐预计算", () => poll(controller.signal));
    return () => {
      controller.abort();
      return stop();
    };
  }
  return { poll: () => poll(), start };
}

function registration(run: Command) {
  const watch = (e: string, v: string) => run(triggers.watch, Uuid.parse(e), Uuid.parse(v));
  return {
    async watch(eventId: string, viewerId: string) {
      await watch(eventId, viewerId);
    },
    async read(eventId: string, viewerId: string) {
      const cached = await watch(eventId, viewerId);
      if (cached === null) return null;
      try {
        if (typeof cached !== "string") throw new Error("缓存不可读");
        return checkResult(eventId, viewerId, JSON.parse(cached));
      } catch {
        await run(triggers.changed, eventId, "");
        return null;
      }
    },
  };
}

function updates(run: Command) {
  async function changed(eventId: string, changeId?: string) {
    await run(triggers.changed, Uuid.parse(eventId), changeId ? Uuid.parse(changeId) : "");
  }
  return {
    changed,
    async profileChanged(userId: string, changeId?: string, eventIds: readonly string[] = []) {
      const known = await run(triggers.linkedEvents, Uuid.parse(userId));
      const related = new Set([...z.array(Uuid).parse(known), ...eventIds]);
      for (const eventId of related) await changed(eventId, changeId);
    },
    async attendance(eventId: string, count: number) {
      await run(
        triggers.attendance,
        Uuid.parse(eventId),
        String(z.int().nonnegative().parse(count)),
      );
    },
    async eraseUser(userId: string) {
      await run(triggers.eraseUser, Uuid.parse(userId), randomUUID());
    },
    async eraseEvent(eventId: string) {
      await run(triggers.eraseEvent, Uuid.parse(eventId));
    },
  };
}

/** 只在业务层核对了当前查看者权限后登记。无资格回调返回 null，暂时故障抛错。 */
export function createMatchRefresh(
  redis: Redis,
  compute: RefreshCompute,
  clock: () => Date = () => new Date(),
  { scope, timeoutMs = 5000 }: Options = {},
) {
  const run = redisCommands(redis, clock, scope);
  return {
    ...registration(run),
    ...updates(run),
    ...polling(run, compute, z.int().positive().max(8000).parse(timeoutMs)),
  };
}

export type MatchRefresh = ReturnType<typeof createMatchRefresh>;
