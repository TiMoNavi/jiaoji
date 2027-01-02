import type { PairSnapshot } from "../evidence/types";

export type JournalSurface = "discover" | "dialogue" | "team";
export type JournalReaction = "skip" | "known" | "interested";

export interface JournalEntry {
  recommendationId?: string;
  eventId: string;
  viewerId: string;
  targetId: string;
  viewerAdmissionId: string;
  targetAdmissionId: string;
  surface: JournalSurface;
  sessionId?: string | null;
  phaseId: string | null;
  phaseVersion: number;
  /** 用 directionKey 生成，只允许摘要。 */
  directionKey: string;
  teamBoardId?: string | null;
  teamId?: string | null;
  snapshot: PairSnapshot;
}

export interface JournalRecord extends Required<JournalEntry> {
  createdAt: Date;
  reaction: JournalReaction | null;
}

export interface DialogueReaction extends Pick<
  JournalEntry,
  "eventId" | "viewerId" | "viewerAdmissionId" | "directionKey"
> {
  sessionId: string;
  reaction: JournalReaction;
  targets: readonly Pick<JournalRecord, "targetId" | "targetAdmissionId" | "recommendationId">[];
}

export interface UsageEntry {
  userId: string;
  eventId: string;
  /** 同一个调用的重试写入沿用这个编号。 */
  callId?: string;
  prompt?: number | null;
  completion?: number | null;
}

export interface UsageTotals {
  calls: number;
  prompt: number;
  completion: number;
  totalTokens: number;
  /** 只要任意一侧的用量没返回，就计作一次用量不完整。 */
  missing: number;
}
