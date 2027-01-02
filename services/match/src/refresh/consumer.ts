import { createHash } from "node:crypto";
import { ACTIVITY_INTERNAL, SIGNUP_INTERNAL, Uuid, type InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { createConsumer, type ConsumerOptions, type EventHandlers } from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { MatchRefresh } from "./index";

type Refresh = Pick<MatchRefresh, "changed" | "profileChanged" | "attendance">;
interface Sources {
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "memberships" | "counts">;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "pool">;
}
type Options = Pick<ConsumerOptions, "db" | "stream" | "instance" | "retryAfterMs"> & {
  timeoutMs?: number;
};

interface Context {
  refresh: Refresh;
  sources: Sources;
  timeoutMs: number;
}

const unavailable = () => new AppError("unavailable", "推荐更新暂不可用，请稍后重试");

// 总线记录失败原因。不能把下游的人员资料、缓存键或连接详情带进日志。
async function bounded<T>(work: () => Promise<T>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(unavailable()), timeoutMs);
      }),
    ]);
  } catch {
    throw unavailable();
  } finally {
    clearTimeout(timer);
  }
}

/** 投递号是“服务名:流水号”。缓存只接收 UUID，重试和不同实例必须映射到同一个变更号。 */
function changeId(id: string) {
  const known = Uuid.safeParse(id);
  if (known.success) return known.data.toLowerCase();
  const hex = createHash("sha256").update("match-refresh:").update(id).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "8" + hex.slice(13, 16),
    "8" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
}

async function memberships(ctx: Context, userId: string) {
  const data = await ctx.sources.signups.memberships({ user_id: userId });
  const { items } = SIGNUP_INTERNAL.memberships.output.parse(data);
  const active = items.filter((item) => item.state === "active");
  return [...new Set(active.map((item) => item.event_id.toLowerCase()))];
}

async function profileChange(ctx: Context, userId: string, change: string) {
  let ids: string[];
  try {
    ids = await bounded(() => memberships(ctx, userId), ctx.timeoutMs);
  } catch {
    // 即使暂时查不到新的入场关系，也先令候选人反向索引里的旧卡失效。
    await bounded(() => ctx.refresh.profileChanged(userId, change), 15_000);
    throw unavailable();
  }
  await bounded(() => ctx.refresh.profileChanged(userId, change, ids), 15_000);
}

async function attendanceCount(sources: Sources, eventId: string) {
  const data = await sources.activities.pool({ event_id: eventId, scope: "checked_in" });
  const { ids } = ACTIVITY_INTERNAL.pool.output.parse(data);
  if (ids !== null) return new Set(ids.map((id) => id.toLowerCase())).size;

  // 关闭签到才用实际入场人数。开启但还没人签到时应保留零；请求失败也不能回退。
  const counts = await sources.signups.counts({ event_ids: [eventId] });
  const { items } = SIGNUP_INTERNAL.counts.output.parse(counts);
  if (items.length === 0) return 0;
  if (items.length !== 1 || items[0]!.event_id.toLowerCase() !== eventId) throw unavailable();
  return z.int().nonnegative().parse(items[0]!.active);
}

function handlers(ctx: Context): EventHandlers {
  const profile = ({ id, payload }: { id: string; payload: { user_id: string } }) =>
    profileChange(ctx, payload.user_id.toLowerCase(), changeId(id));
  const changed = (eventId: string, id: string) =>
    bounded(() => ctx.refresh.changed(eventId.toLowerCase(), changeId(id)), ctx.timeoutMs);
  const attendance = async (id: string) => {
    const eventId = id.toLowerCase();
    const count = await bounded(() => attendanceCount(ctx.sources, eventId), ctx.timeoutMs);
    // 缓存按本场到场高点合并，累计十人且距上次满五分钟。重放不会多加人数。
    await bounded(() => ctx.refresh.attendance(eventId, count), ctx.timeoutMs);
  };
  return {
    "profile.published": profile,
    "profile.withdrawn": profile,
    "profile.fact.changed": profile,
    "consent.changed": async (entry) => {
      if (entry.payload.purpose === "match") await profile(entry);
    },
    "event.phase.changed": ({ id, payload }) => changed(payload.event_id, id),
    "activity.checkin.changed": ({ payload }) => attendance(payload.event_id),
    "event.member.changed": async ({ id, payload }) => {
      if (payload.state === "active") await attendance(payload.event_id);
      if (payload.state === "left" || payload.state === "removed")
        await changed(payload.event_id, id);
    },
  };
}

export function createRefreshConsumer(
  redis: Redis,
  refresh: Refresh,
  sources: Sources,
  options: Options,
) {
  const { timeoutMs = 6_000, ...optionsForStream } = options;
  const consumer = createConsumer({
    ...optionsForStream,
    redis,
    name: "match-refresh",
    handlers: handlers({ refresh, sources, timeoutMs }),
    // 下游故障持续期间保留待确认投递，恢复后按当前状态重算，不丢掉最后一次权限变化。
    maxAttempts: Number.MAX_SAFE_INTEGER,
  });
  let ready = false;
  async function poll() {
    try {
      if (!ready) {
        await bounded(() => consumer.ensureGroup(), timeoutMs);
        ready = true;
      }
      return await consumer.poll();
    } catch {
      ready = false;
      throw unavailable();
    }
  }
  return { poll };
}
