/** 活动内发现独立轮换。对话和队伍沿用全局 UTC 整点、自然日上限。 */
import { DEFAULT_EXPOSURE, type ExposureConfig } from "./exposure";
import { claimant } from "./exposure/claim";
import { dialogueLedger, reviewExposure } from "./exposure/ledger";
import { preferenceMethods } from "./exposure/preferences";
import { PREFIX, type ExposureRedis, type PendingSource } from "./exposure/shared";

export type {
  ExposureCandidate,
  ExposureQuery,
  ExposureRedis,
  ExposureResult,
  PendingSource,
} from "./exposure/shared";

export function createExposureLimits(
  redis: ExposureRedis,
  contact: PendingSource,
  prefix = PREFIX,
  config: ExposureConfig = DEFAULT_EXPOSURE,
) {
  const claim = claimant(redis, contact, prefix, config);
  const reader = { redis, contact, prefix, config };
  return {
    claim,
    dialogue: (at: number) => dialogueLedger(reader, claim, at),
    review: (ids: string[], at: number) => reviewExposure(reader, ids, at),
    ...preferenceMethods(redis, prefix),
  };
}

export type ExposureLimits = ReturnType<typeof createExposureLimits>;

/** 旧对话的注入入口。尚未接入真实积压来源时暂停新增人物。 */
export function redisExposure(
  redis: ExposureRedis,
  config: ExposureConfig = DEFAULT_EXPOSURE,
  prefix = PREFIX,
  contact?: PendingSource,
) {
  const claim = claimant(redis, contact, prefix, config);
  return (at: number) => dialogueLedger({ redis, config, prefix, contact }, claim, at);
}
