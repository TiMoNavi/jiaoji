import type { EventContext, ProfileCandidate } from "@jiaoji/schema";
import type { NeedEvidence } from "../evidence";
import { matchContext, omitCommercialIntent } from "../types";
import { modelText } from "../verify";

// 不能等理由写完再做字面检查，短理由可能已从整句里择出一部分。
// 按编号去掉整条不允许引用的资料，排序数据保持原授权范围。
export function eventProfiles(
  event: EventContext,
  viewer: ProfileCandidate,
  people: Map<string, ProfileCandidate>,
) {
  const context = matchContext(event);
  if (!omitCommercialIntent(context)) return { viewer, people };
  const select = (profile: ProfileCandidate) => {
    const excluded = new Set(
      [...profile.rank, ...profile.cite]
        .filter((fact) => modelText(fact.text, context) !== fact.text)
        .map((fact) => fact.id),
    );
    return { ...profile, cite: profile.cite.filter((item) => !excluded.has(item.id)) };
  };
  return { viewer: select(viewer), people: new Map([...people].map(([id, p]) => [id, select(p)])) };
}

export function eventNeed(event: EventContext, needs?: NeedEvidence) {
  if (!needs) return;
  const context = matchContext(event);
  if (!omitCommercialIntent(context)) return needs;
  if (needs.cite.every((item) => modelText(item.text, context) === item.text)) return needs;
  return { ...needs, cite: [], hasPrivate: true };
}
