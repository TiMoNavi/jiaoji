import type { ExposureLedger } from "../pipeline";
import type { ExposureConfig, PersonalLimit } from "../exposure";
import type { claimant } from "./claim";
import { pendingCounts } from "./pending";
import {
  bounded,
  keys,
  numeric,
  readLimit,
  type ExposureRedis,
  type PendingSource,
} from "./shared";

interface Snapshot {
  hour: number;
  chat: number;
  discovery: number;
  pending: number;
  limit: PersonalLimit;
}

function fields(prefix: string, at: number, id: string) {
  const row = keys(prefix, at, id, "");
  return [row.hour, row.chat, row.discovery, row.quiet, row.personal];
}

interface Reader {
  redis: ExposureRedis;
  config: ExposureConfig;
  prefix: string;
  contact?: PendingSource;
}

async function load({ redis, prefix, contact }: Reader, at: number, userIds: readonly string[]) {
  const ids = [...new Set(userIds.map((id) => id.toLowerCase()))];
  const state = new Map<string, Snapshot>();
  if (!ids.length) return state;
  const [values, counts] = await Promise.all([
    bounded(redis.mGet(ids.flatMap((id) => fields(prefix, at, id)))),
    pendingCounts(contact, ids),
  ]);
  ids.forEach((id, index) => {
    const i = index * 5;
    state.set(id, {
      hour: numeric(values[i]),
      chat: numeric(values[i + 1]),
      discovery: numeric(values[i + 2]),
      pending: counts.get(id)!,
      limit: readLimit(values[i + 3], values[i + 4]),
    });
  });
  return state;
}

export function dialogueLedger(
  reader: Reader,
  claim: ReturnType<typeof claimant>,
  at: number,
): ExposureLedger {
  let current = new Map<string, Snapshot>();
  let failed = false;
  const snapshot = (id: string) => current.get(id.toLowerCase());
  return {
    async load(userIds) {
      try {
        current = await load(reader, at, userIds);
        failed = false;
      } catch {
        current.clear();
        failed = true;
      }
    },
    windowCount: (id) => snapshot(id)?.hour ?? 0,
    dayCount: (id) => snapshot(id)?.chat ?? 0,
    personalCount: (id) => (snapshot(id)?.chat ?? 0) + (snapshot(id)?.discovery ?? 0),
    pendingRequests: (id) => snapshot(id)?.pending ?? reader.config.pendingRequestCap,
    limit: (id) => snapshot(id)?.limit,
    async recordExposure(userIds) {
      if (failed) return [];
      const result = await claim({
        viewerId: "",
        eventId: "",
        surface: "dialogue",
        at,
        limit: reader.config.perQuery,
        candidates: userIds.map((userId) => ({ userId, tier: 1 })),
      });
      return result.ids;
    },
  };
}
