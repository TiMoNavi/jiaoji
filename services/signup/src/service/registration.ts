import { AppError } from "@jiaoji/server";
import { sql } from "drizzle-orm";
import { lockEvent } from "./access";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

type Decisions = { eligible: Set<string>; guard: () => void };
type Batch = { eventId: string; userIds: string[]; releases: string[] };
const busy = () => new AppError("unavailable", "暂时无法核对必填报名题，请稍后重试");

async function query(runtime: SignupRuntime, batch: Batch) {
  const eligible = new Set<string>();
  const { eventId, userIds, releases } = batch;
  for (let i = 0; i < userIds.length; i += 5000) {
    const ids = userIds.slice(i, i + 5000).map((id) => id.toLowerCase());
    const response = await runtime.rosters
      .beginRegistration({
        event_id: eventId.toLowerCase(),
        user_ids: ids,
      })
      .catch(() => {
        throw busy();
      });
    releases.push(response.token);
    const requested = new Set(ids);
    for (const id of response.eligible) {
      if (!requested.has(id.toLowerCase())) throw busy();
      eligible.add(id.toLowerCase());
    }
  }
  return eligible;
}

async function release(runtime: SignupRuntime, token: string) {
  const finish = () => runtime.rosters.finishRegistration({ token });
  try {
    await finish();
  } catch {
    await finish();
  }
}

/** 名单服务保留已核对的题版 60 秒。回到成员事务时再次计时，超时则回滚。 */
export async function reviewed<T>(
  runtime: SignupRuntime,
  eventId: string,
  userIds: string[],
  action: (decisions: Decisions) => Promise<T>,
) {
  const releases: string[] = [];
  const start = performance.now();
  const guard = () => {
    if (performance.now() - start >= 30_000)
      throw new AppError("conflict", "报名核对超时，请刷新重试");
  };
  try {
    const eligible = await query(runtime, { eventId, userIds, releases });
    guard();
    return await action({ eligible, guard });
  } finally {
    await releaseAll(runtime, releases);
  }
}

async function releaseAll(runtime: SignupRuntime, releases: string[]) {
  const results = await Promise.allSettled(releases.map((token) => release(runtime, token)));
  if (results.some((r) => r.status === "rejected")) {
    throw new AppError(
      "unavailable",
      "报名结果请先刷新核对。核验状态将在一分钟内恢复，再试不会重复占位",
    );
  }
}

// 仅在两次加锁之间识别同一条申请。PostgreSQL 更新行会改变 xmin，即便时间精度相同。
export const applicationVersion = sql<string>`xmin::text`;
export const needsRegistration = Symbol("待核对必填题");

/** 首次检查先判断权限与状态。释放成员锁后才查名单，取到结果重入事务再复核。 */
export async function withRegistration<T>(
  runtime: SignupRuntime,
  eventId: string,
  userId: string,
  attempt: (tx: Transaction, checked: boolean) => Promise<T | typeof needsRegistration>,
): Promise<T> {
  const run = (checked: boolean, guard?: () => void) =>
    runtime.db.transaction(async (tx): Promise<T | typeof needsRegistration> => {
      await lockEvent(tx, eventId);
      guard?.();
      const value = await attempt(tx, checked);
      guard?.();
      return value;
    });
  const first = await run(false);
  if (first !== needsRegistration) return first;
  return reviewed(runtime, eventId, [userId], async ({ eligible, guard }) => {
    if (!eligible.has(userId.toLowerCase()))
      throw new AppError("conflict", "请先由参加者补齐本场最新的必填报名题，提交后重试", {
        registration_required: true,
      });
    const result = await run(true, guard);
    if (result === needsRegistration)
      throw new AppError("conflict", "报名状态已变化，请刷新后重试");
    return result;
  });
}
