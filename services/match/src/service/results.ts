import { Uuid, type PersonBrief } from "@jiaoji/schema";
import type { Reader, SessionState } from "./types";

export class MatchError extends Error {}

export function detailSourceError({ conversationId, recommendationId, eventId, grantId }: Reader) {
  if (grantId !== undefined) {
    if (conversationId !== undefined || recommendationId !== undefined)
      return "不能同时指定来信、对话或推荐记录，请从原来信重新打开";
    if (!eventId || !Uuid.safeParse(grantId).success)
      return "活动或来信编号无效，请从原来信重新打开";
  }
  if (conversationId !== undefined && recommendationId !== undefined)
    return "不能同时指定对话和推荐编号，请从原对话或推荐卡片重新打开";
  if (recommendationId !== undefined && !eventId) return "缺少活动编号，请从原推荐卡片重新打开";
  if (recommendationId !== undefined && !Uuid.safeParse(recommendationId).success)
    return "推荐编号无效，请从原推荐卡片重新打开";
  if (conversationId !== undefined && !conversationId) return "对话编号无效，请从原对话重新打开";
}

export function runPerson(state: SessionState | undefined, id: string) {
  const key = state?.briefs[id]?.recommendation_id;
  return state?.runs
    .flatMap((run) => run.people)
    .find((person) => person.id === id && person.recommendation_id === key);
}

/** 这次对话里最近一次推荐过的人，简卡上沿用当时的理由（没有就空） */
export function runBrief(state: SessionState | undefined, id: string): Partial<PersonBrief> {
  return state?.briefs[id] ?? {};
}
