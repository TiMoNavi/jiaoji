/**
 * 多实例共用的曝光账本（09 第 2.6 节）。口径和进程内版本一样：按整点的时间窗和 UTC 自然日，
 * 不分活动。记数时用脚本原子地复核上限，两个实例同时推同一个人也不会超过。
 * 本人设置的限额和待处理的介绍请求目前没有来源，和进程内版本一样按没有处理。
 */
import { DEFAULT_EXPOSURE, type ExposureConfig } from "./exposure";
import type { ExposureLedger } from "./pipeline";

export interface ExposureRedis {
  mGet(keys: string[]): Promise<(string | null)[]>;
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
}

const HOUR = 60 * 60 * 1000;

/** KEYS 按人成对（时间窗、当天）；返回记上了的人的序号（从 0 起） */
const CLAIM = `
local accepted = {}
for i = 1, #KEYS, 2 do
  local window = tonumber(redis.call('GET', KEYS[i]) or '0')
  local day = tonumber(redis.call('GET', KEYS[i + 1]) or '0')
  if window < tonumber(ARGV[1]) and day < tonumber(ARGV[2]) then
    redis.call('INCR', KEYS[i])
    redis.call('EXPIRE', KEYS[i], 7200)
    redis.call('INCR', KEYS[i + 1])
    redis.call('EXPIRE', KEYS[i + 1], 172800)
    table.insert(accepted, (i - 1) / 2)
  end
end
return accepted
`;

export function redisExposure(
  redis: ExposureRedis,
  config: ExposureConfig = DEFAULT_EXPOSURE,
  prefix = "jiaoji:match:exposure",
) {
  return (at: number): ExposureLedger => {
    const moment = new Date(at - (at % HOUR)).toISOString();
    const keys = (userId: string) => [
      `${prefix}:window:${moment.slice(0, 13)}:${userId}`,
      `${prefix}:day:${moment.slice(0, 10)}:${userId}`,
    ];
    const counts = new Map<string, { window: number; day: number }>();
    return {
      async load(userIds) {
        if (!userIds.length) return;
        const values = await redis.mGet(userIds.flatMap(keys));
        userIds.forEach((userId, index) =>
          counts.set(userId, {
            window: Number(values[index * 2] ?? 0),
            day: Number(values[index * 2 + 1] ?? 0),
          }),
        );
      },
      windowCount: (userId) => counts.get(userId)?.window ?? 0,
      dayCount: (userId) => counts.get(userId)?.day ?? 0,
      pendingRequests: () => 0,
      limit: () => undefined,
      async recordExposure(userIds) {
        if (!userIds.length) return [];
        const accepted = (await redis.eval(CLAIM, {
          keys: userIds.flatMap(keys),
          arguments: [String(config.windowCap), String(config.dailyCap)],
        })) as number[];
        return accepted.map((index) => userIds[Number(index)]!);
      },
    };
  };
}
