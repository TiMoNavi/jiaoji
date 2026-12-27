/**
 * 曝光限流（09 第 2.6 节，D45）：固定数字的限流，不做按份额的节流和各种例外。
 *
 * 曝光 = 某人出现在别人最终看到的结果里；介绍请求 = 别人点了“想认识 TA”。两者分开计数。
 * 生产计数与本人设置保存在 Redis，介绍积压由 contact 实时提供。
 */

export interface ExposureConfig {
  /** 每次查询最多返回几人 */
  perQuery: number;
  /** 每人每个时间窗最多出现几次 */
  windowCap: number;
  /** 每人每天最多出现几次 */
  dailyCap: number;
  /** 有留言的未处理请求上限，旧服务只提供总数时沿用此上限 */
  pendingRequestCap: number;
  /** 没有留言的未处理请求上限 */
  pendingWithoutMessageCap?: number;
  /** 默认时间窗，没有时段时使用 */
  defaultWindowMs: number;
}

const DEFAULT_WITHOUT_MESSAGE_CAP = 20;

export const DEFAULT_EXPOSURE: ExposureConfig = {
  perQuery: 4,
  windowCap: 3,
  dailyCap: 12,
  pendingRequestCap: 5,
  pendingWithoutMessageCap: DEFAULT_WITHOUT_MESSAGE_CAP,
  defaultWindowMs: 60 * 60 * 1000,
};

/** 本人设置：只能比默认更严（09 第 2.6 节） */
export interface PersonalLimit {
  /** 今天最多接受几个介绍 */
  maxIntrosToday?: number;
  /** 免打扰中 */
  quiet?: boolean;
}

export interface PendingGroups {
  withMessage: number;
  withoutMessage: number;
}

export function reachedPendingCap(counts: PendingGroups, config: ExposureConfig) {
  const withoutMessageCap = config.pendingWithoutMessageCap ?? DEFAULT_WITHOUT_MESSAGE_CAP;
  return (
    counts.withMessage >= config.pendingRequestCap || counts.withoutMessage >= withoutMessageCap
  );
}

export interface ExposureState {
  /** 当前窗口内此人的曝光数 */
  windowCount(userId: string): number;
  /** 今天此人的曝光数 */
  dayCount(userId: string): number;
  /** 本人设置更低上限时合计发现、对话和队伍，默认对话上限单独计算。 */
  personalCount?(userId: string): number;
  /** 未处理的介绍请求数 */
  pendingRequests(userId: string): number;
  /** 老账本只有总数，按原门槛判断 */
  pendingBlocked?(userId: string, config: ExposureConfig): boolean;
  limit(userId: string): PersonalLimit | undefined;
}

export type BlockReason =
  "quiet" | "personal_limit" | "daily_cap" | "window_cap" | "pending_requests";

/** 返回被限流的原因；没有限流返回 undefined。任何一条命中都不再推荐此人 */
export function decideExposure(
  userId: string,
  state: ExposureState,
  config = DEFAULT_EXPOSURE,
): BlockReason | undefined {
  const limit = state.limit(userId);
  const day = state.dayCount(userId);
  if (limit?.quiet) return "quiet";
  const personal = state.personalCount?.(userId) ?? day;
  if (limit?.maxIntrosToday !== undefined && personal >= limit.maxIntrosToday)
    return "personal_limit";
  if (day >= config.dailyCap) return "daily_cap";
  if (state.windowCount(userId) >= config.windowCap) return "window_cap";
  const paused =
    state.pendingBlocked?.(userId, config) ??
    state.pendingRequests(userId) >= config.pendingRequestCap;
  if (paused) return "pending_requests";
  return undefined;
}

/** 内存实现：评测的模拟查询流和单元测试使用 */
export class InMemoryExposure implements ExposureState {
  private readonly events: { userId: string; at: number }[] = [];
  private readonly pending = new Map<string, PendingGroups>();
  private readonly limits = new Map<string, PersonalLimit>();

  constructor(
    private windowStart: number,
    private readonly dayStart: number = windowStart,
  ) {}

  /** 进入新的时段：窗口曝光清零，全天保留 */
  startWindow(at: number) {
    this.windowStart = at;
  }

  recordExposure(userIds: readonly string[], at: number) {
    for (const userId of userIds) {
      this.events.push({ userId, at });
    }
  }

  setLimit(userId: string, limit: PersonalLimit) {
    this.limits.set(userId, limit);
  }

  private groups(userId: string) {
    return this.pending.get(userId) ?? { withMessage: 0, withoutMessage: 0 };
  }

  addRequest(userId: string, kind: keyof PendingGroups = "withMessage") {
    const counts = this.groups(userId);
    counts[kind]++;
    this.pending.set(userId, counts);
  }

  resolveRequest(userId: string, kind: keyof PendingGroups = "withMessage") {
    const counts = this.pending.get(userId);
    if (counts && counts[kind] > 0) counts[kind]--;
  }

  windowCount(userId: string) {
    return this.events.filter((e) => e.userId === userId && e.at >= this.windowStart).length;
  }

  dayCount(userId: string) {
    return this.events.filter((e) => e.userId === userId && e.at >= this.dayStart).length;
  }

  pendingRequests(userId: string) {
    const counts = this.groups(userId);
    return counts.withMessage + counts.withoutMessage;
  }

  pendingBlocked(userId: string, config: ExposureConfig) {
    return reachedPendingCap(this.groups(userId), config);
  }

  limit(userId: string) {
    return this.limits.get(userId);
  }

  /** 全场曝光分布，评测和主办方看板的聚合指标使用 */
  distribution(users: readonly string[]) {
    const counts = users.map((id) => this.events.filter((e) => e.userId === id).length);
    const total = counts.reduce((a, b) => a + b, 0);
    const sorted = counts.toSorted((a, b) => a - b);
    const gini = total
      ? sorted.reduce((sum, value, i) => sum + (2 * i + 1 - sorted.length) * value, 0) /
        (sorted.length * total)
      : 0;
    return {
      total,
      max: Math.max(0, ...counts),
      maxShare: total ? Math.max(0, ...counts) / total : 0,
      zeroShare: users.length ? counts.filter((n) => n === 0).length / users.length : 0,
      gini,
    };
  }
}
