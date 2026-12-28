import type { NeedEvidence } from "../evidence";
import type { NeedsService } from "../needs/service";
import type { ExposureQuery, ExposureResult } from "../exposure/shared";
import type { Journal } from "../journal";
import type { ChatFn } from "../models";
import type { MatchRefresh } from "../refresh";
import type { DiscoverySources } from "./access";

export interface DiscoveryOptions {
  chat?: ChatFn;
  sources: DiscoverySources;
  journal: Journal;
  needs: {
    member?: NeedsService["member"];
    evidence(actor: string, event: string, ids: string[]): Promise<Map<string, NeedEvidence>>;
  };
  claim: (input: ExposureQuery) => Promise<ExposureResult>;
  reviewExposure?: (ids: string[], at: number) => Promise<Set<string>>;
  clock: () => Date;
  cache?: Pick<MatchRefresh, "read">;
  loadIntent?: (
    actor: string,
    sessionId: string,
    recommendationId: string,
  ) => Promise<string | undefined>;
}
