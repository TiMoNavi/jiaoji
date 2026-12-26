import { AppError } from "@jiaoji/server";
import { sql } from "drizzle-orm";
import { lockEvent } from "./access";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

export async function registrationComplete(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
) {
  try {
    const result = await runtime.rosters.registrationComplete({
      event_id: eventId.toLowerCase(),
      user_id: userId.toLowerCase(),
    });
    return result.complete === true;
  } catch {
    throw new AppError("unavailable", "暂时无法核对必填报名题，请稍后重试");
  }
}

// 仅在两次加锁之间识别同一条申请。PostgreSQL 更新行会改变 xmin，即便时间精度相同。
export const applicationVersion = sql<string>`xmin::text`;
export const needsRegistration = Symbol("待核对必填题");

/**
 * 先在活动锁内核对权限、状态和名额。只有将要新增报名或入场时，才返回 needsRegistration。
 * 名单服务也可能使用同一个数据库连接，先释放锁和事务再查答卷。
 * 取到结果后重新加锁、复核原有条件，任何写入都必须在返回标记的判断之后。
 */
export async function withRegistration<T>(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
  attempt: (tx: Transaction, checked: boolean) => Promise<T | typeof needsRegistration>,
): Promise<T> {
  const run = (checked: boolean) =>
    runtime.db.transaction(async (tx): Promise<T | typeof needsRegistration> => {
      await lockEvent(tx, eventId);
      return attempt(tx, checked);
    });
  const first = await run(false);
  if (first !== needsRegistration) return first;
  if (!(await registrationComplete(runtime, eventId, userId))) {
    throw new AppError("conflict", "请先由参加者补齐本场最新的必填报名题，提交后重试");
  }
  const result = await run(true);
  if (result === needsRegistration) throw new AppError("conflict", "报名状态已变化，请刷新后重试");
  return result;
}
