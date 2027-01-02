import type { MatchRuntime } from "./runtime";
import type { ExposureLedger } from "../pipeline";
import { InMemoryExposure } from "../exposure";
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
