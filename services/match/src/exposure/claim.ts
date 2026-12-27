import { DEFAULT_EXPOSURE, reachedPendingCap, type ExposureConfig } from "../exposure";
import { claimScript } from "./claim-script";
import { pendingCounts } from "./pending";
import {
  bounded,
  keys,
  unavailable,
  type ExposureQuery,
  type ExposureCandidate,
  type ExposureRedis,
  type PendingSource,
  type ExposureResult,
} from "./shared";

function uniqueCandidates(input: ExposureQuery) {
  const pool = new Map<string, ExposureCandidate>();
  for (const candidate of input.candidates) {
    const { userId, tier, score = 0 } = candidate;
    const id = userId.toLowerCase();
    if (
      !id ||
      id === input.viewerId.toLowerCase() ||
      tier <= 0 ||
      !Number.isFinite(tier) ||
      !Number.isFinite(score)
    )
      continue;
    const old = pool.get(id);
    if (!old || old.tier < tier || (old.tier === tier && (old.score ?? 0) < score))
      pool.set(id, { userId, tier, score });
  }
  return pool;
}

interface ClaimContext {
  redis: ExposureRedis;
  prefix: string;
  config: ExposureConfig;
}

function candidateKeys(prefix: string, query: ExposureQuery, id: string) {
  const k = keys(prefix, query.at, id, query.eventId);
  return [k.hour, k.chat, k.discovery, k.quiet, k.personal, k.rotation, k.index];
}

async function reserve(context: ClaimContext, query: ExposureQuery, eligible: ExposureCandidate[]) {
  const { redis, prefix, config } = context;
  const limit = query.surface === "discover" ? query.limit : Math.min(query.limit, config.perQuery);
  const response = await bounded(
    redis.eval(claimScript, {
      keys: eligible.flatMap((row) => candidateKeys(prefix, query, row.userId)),
      arguments: [
        query.surface,
        String(limit),
        String(config.windowCap),
        String(config.dailyCap),
        ...eligible.flatMap((row) => [String(row.tier), String(row.score ?? 0)]),
      ],
    }),
  );
  if (
    !Array.isArray(response) ||
    response.length > limit ||
    new Set(response).size !== response.length
  )
    throw unavailable();
  return response.map((index: unknown) => {
    if (typeof index !== "number" || !Number.isInteger(index) || !eligible[index])
      throw unavailable();
    return eligible[index].userId;
  });
}

export function claimant(
  redis: ExposureRedis,
  contact: PendingSource | undefined,
  prefix: string,
  config = DEFAULT_EXPOSURE,
) {
  return async function claim(query: ExposureQuery): Promise<ExposureResult> {
    try {
      const pool = uniqueCandidates(query);
      if (!pool.size || !Number.isSafeInteger(query.limit) || query.limit <= 0)
        return { ids: [], unavailable: false };
      const counts = await pendingCounts(contact, [...pool.keys()]);
      const eligible = [...pool]
        .filter(([id]) => !reachedPendingCap(counts.get(id)!, config))
        .map(([, row]) => row);
      const ids = eligible.length ? await reserve({ redis, prefix, config }, query, eligible) : [];
      return { ids, unavailable: false };
    } catch {
      return { ids: [], unavailable: true };
    }
  };
}
