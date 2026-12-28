import type { CONTACT_EXCHANGE, InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { DEFAULT_EXPOSURE, type PersonalLimit } from "../exposure";

export interface ExposureRedis {
  mGet(keys: string[]): Promise<(string | null)[]>;
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
}
export type PendingSource = Pick<InternalApi<typeof CONTACT_EXCHANGE>, "pendingIntroductions">;

export interface ExposureCandidate {
  userId: string;
  /** 仅排序使用。双向互补 3、单向 2、同好或相关话题 1，其他合格成员 0。 */
  tier: number;
  score?: number;
}

export interface ExposureQuery {
  at: number;
  eventId: string;
  viewerId: string;
  candidates: readonly ExposureCandidate[];
  surface: "discover" | "dialogue" | "team";
  limit: number;
}

export interface ExposureResult {
  ids: string[];
  /** 只给调用处决定如何补位，不把某个人暂停的原因传给读者。 */
  unavailable: boolean;
}

export function unavailable() {
  return new AppError("unavailable", "暂时无法确认推荐设置，请稍后重试");
}

export async function bounded<T>(task: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(unavailable()), 6_000);
  });
  try {
    return await Promise.race([task, deadline]);
  } catch {
    throw unavailable();
  } finally {
    clearTimeout(timer);
  }
}

export const PREFIX = "jiaoji:match:exposure";
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export function keys(prefix: string, at: number, id: string, event: string) {
  const instant = new Date(at).toISOString(),
    user = id.toLowerCase();
  const day = instant.slice(0, 10);
  return {
    hour: `${prefix}:window:${instant.slice(0, 13)}:${user}`,
    chat: `${prefix}:day:${day}:${user}`,
    discovery: `${prefix}:discover:${day}:${user}`,
    quiet: `${prefix}:quiet:${user}`,
    personal: `${prefix}:limit:${day}:${user}`,
    rotation: `${prefix}:rotation:${day}:${event.toLowerCase()}:${user}`,
    index: `${prefix}:index:${day}:${user}`,
  };
}

export function numeric(raw: string | null | undefined) {
  if (raw === null) return 0;
  if (!raw || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw unavailable();
  return Number(raw);
}

export function readLimit(
  quiet: string | null | undefined,
  limit: string | null | undefined,
): PersonalLimit {
  if (quiet !== null && quiet !== "1") throw unavailable();
  const value = limit === null ? undefined : numeric(limit);
  if (value !== undefined && value > DEFAULT_EXPOSURE.dailyCap) throw unavailable();
  return { quiet: quiet === "1", ...(value !== undefined ? { maxIntrosToday: value } : {}) };
}
