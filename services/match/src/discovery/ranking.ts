import { AppError } from "@jiaoji/server";
import type { PairSnapshot } from "../evidence";
import { judgePair } from "../evidence";
import { matchesSnapshot, snapshot } from "../evidence/snapshot";
import type { RefreshResult } from "../refresh";
import { confirmPeople, peopleOpen, readFrame } from "./access";
import { discovery, gather, pair, type Pool, type Search } from "./direction";
import type { DiscoveryOptions } from "./options";

export interface Ranked {
  userId: string;
  priority: number;
  snapshot: PairSnapshot;
}

export function rank(pool: Pool, search: Search, userId: string): Ranked | null {
  const input = pair(pool, search, userId);
  const decision = judgePair(input);
  if (!decision.card) return null;
  return {
    userId,
    priority: search.planet ? 0 : decision.priority,
    snapshot: snapshot(input, decision.card),
  };
}

function ordered(pool: Pool, cache?: RefreshResult | null) {
  const { frame } = pool;
  const hot =
    cache && cache.phaseId === frame.phaseId && cache.phaseVersion === frame.phaseVersion
      ? cache.candidates
      : [];
  return new Map(hot.map((item) => [item.userId, item]));
}

/** 预计算只提供顺序提示，不代替实时授权。重算后版本变化的候选失去提示，仍按新事实参与。 */
export function candidates(
  pool: Pool,
  search: Search,
  excluded: ReadonlySet<string>,
  cache?: RefreshResult | null,
) {
  const hot = ordered(pool, cache);
  const all: Ranked[] = [];
  const ready: Ranked[] = [];
  for (const userId of pool.frame.people.keys()) {
    if (excluded.has(userId)) continue;
    const current = rank(pool, search, userId);
    if (!current) continue;
    const prior = hot.get(userId);
    if (
      prior &&
      prior.priority === current.priority &&
      matchesSnapshot(current.snapshot, prior.snapshot)
    )
      ready.push(current);
    else all.push(current);
  }
  return [...ready, ...all].sort((a, b) => b.priority - a.priority);
}

export function precompute(options: DiscoveryOptions) {
  return async (
    eventId: string,
    viewerId: string,
    signal: AbortSignal,
  ): Promise<RefreshResult | null> => {
    signal.throwIfAborted();
    const frame = await readFrame(options.sources, options.clock, viewerId, eventId).catch(
      (error) => {
        if (error instanceof AppError && ["not_found", "forbidden"].includes(error.code))
          return null;
        throw error;
      },
    );
    if (!frame || frame.ended) return null;
    const pool = await gather(options, frame);
    signal.throwIfAborted();
    const search = discovery(pool, {});
    const excluded = await options.journal.excluded(viewerId, eventId, search.key);
    signal.throwIfAborted();
    if (!(await peopleOpen(options.sources, eventId))) return null;
    return {
      phaseId: frame.phaseId,
      phaseVersion: frame.phaseVersion,
      candidates: candidates(pool, search, excluded).slice(0, 20),
    };
  };
}

export async function choose(options: DiscoveryOptions, pool: Pool, search: Search, limit: number) {
  if (!limit) return { selected: [], paused: false };
  const { actor: viewerId, event } = pool.frame;
  const batch = search.surface === "discover" && !search.need && !search.planet;
  const [excluded, cache] = await Promise.all([
    options.journal.excluded(viewerId, event.id, search.key),
    batch
      ? options.cache?.read(event.id, viewerId).catch(() => {
          console.warn("推荐缓存暂不可用，改用当前发布资料核对");
          return null;
        })
      : null,
  ]);
  const ranked = candidates(pool, search, excluded, cache);
  if (!ranked.length) return { selected: [], paused: false };
  await confirmPeople(options.sources, event.id);
  const { ids, unavailable } = await options.claim({
    at: +options.clock(),
    eventId: event.id,
    viewerId,
    surface: search.surface,
    limit,
    candidates: ranked.map((row) => ({ userId: row.userId, tier: row.priority })),
  });
  const byId = new Map(ranked.map((row) => [row.userId, row]));
  const selected = unavailable
    ? []
    : [...new Set(ids)].slice(0, limit).flatMap((id) => byId.get(id) ?? []);
  return { selected, paused: unavailable };
}
