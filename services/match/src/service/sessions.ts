import type { MatchRuntime } from "./runtime";
import type { ExposureLedger } from "../pipeline";
import { InMemoryExposure } from "../exposure";
import { RecallIndex } from "../recall";
import type { MatchSessions, SessionState } from "./types";

export function ledgerFor(runtime: MatchRuntime, at: number): ExposureLedger {
  const { options, ledgers } = runtime;

  if (options.exposure) return options.exposure(at);
  const day = new Date(at).toISOString().slice(0, 10);
  let ledger = ledgers.get(day);
  if (!ledger) {
    ledgers.clear();
    ledger = new InMemoryExposure(at - (at % HOUR), Date.parse(`${day}T00:00:00Z`));
    ledgers.set(day, ledger);
  }
  ledger.startWindow(at - (at % HOUR));
  return ledger;
}

export async function indexFor(runtime: MatchRuntime, eventId: string, viewerId: string) {
  const { indexes, now, data } = runtime;

  const hit = indexes.get(`${eventId}:${viewerId}`);
  if (hit && now() - hit.at < 60_000) return hit;
  const cards = await data.members(eventId, viewerId);
  const entry = { at: now(), viewer: viewerId, cards, index: new RecallIndex(cards) };
  indexes.set(`${eventId}:${viewerId}`, entry);
  return entry;
}

export const emptySession = (): SessionState => ({
  known: [],
  skipped: [],
  interested: [],
  seen: [],
  hints: [],
  runs: [],
  drafts: [],
  briefs: {},
});

export class MemorySessions implements MatchSessions {
  private readonly map = new Map<string, SessionState>();
  async get(id: string) {
    return structuredClone(this.map.get(id) ?? emptySession());
  }
  async set(id: string, state: SessionState) {
    this.map.set(id, structuredClone(state));
  }
}

/** 会话状态按“用户 + 对话”存，别人猜到对话 ID 也读不到 */
export const sessionKey = (o: { userId: string; conversationId?: string }) =>
  `${o.userId}:${o.conversationId ?? ""}`;

const HOUR = 60 * 60 * 1000;
