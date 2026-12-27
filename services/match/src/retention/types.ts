import type { Db } from "@jiaoji/db";
import type { InternalApi, ROSTER_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { Redis } from "ioredis";
import type { FeedbackSources, Transaction } from "../feedback/access";

export interface DueItem {
  event_id: string;
  ends_at: string;
}
export interface RetentionSources extends FeedbackSources {
  events: FeedbackSources["events"] & {
    retentionDue(input: {
      cursor?: string;
      limit: number;
    }): Promise<{ items: DueItem[]; next_cursor: string | null }>;
  };
  rosters: Pick<InternalApi<typeof ROSTER_INTERNAL>, "cleanup">;
}

export interface RetentionOptions {
  redis: Redis;
  /** 在本地事务内执行。可先取推荐记录关联的会话，清除缓存须可重复，失败要抛错。 */
  eraseUser(userId: string, tx: Transaction): Promise<void>;
  eraseEvent(eventId: string, tx: Transaction): Promise<void>;
}
export interface Context extends RetentionOptions {
  db: Db;
  sources: RetentionSources;
  clock: () => Date;
}

export function unavailable() {
  return new AppError("unavailable", "本场数据清理未完成，请稍后重试");
}

// 拦住可能包含原始 SQL 参数或缓存键的错误，交给轮询器的日志只说明需要重试。
export async function protect<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch {
    throw unavailable();
  }
}

export async function bounded<T>(task: Promise<T>, milliseconds = 6_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(unavailable()), milliseconds);
  });
  try {
    return await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
