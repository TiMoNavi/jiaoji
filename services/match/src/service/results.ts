import type { SessionState } from "./types";
import type { PersonBrief } from "@jiaoji/schema";

export class MatchError extends Error {}

/** 这次对话里最近一次推荐过的人，简卡上沿用当时的理由（没有就空） */
export function runBrief(state: SessionState | undefined, id: string): Partial<PersonBrief> {
  return state?.briefs[id] ?? {};
}
