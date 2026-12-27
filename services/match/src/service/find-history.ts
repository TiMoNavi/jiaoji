import type { RunRecord, SessionState } from "./types";
import type { MatchItem, Matched } from "./find";
import type { Archetype } from "../types";
import { clip } from "./text";
import { coverage } from "../present";

function rememberBriefs(state: SessionState, items: MatchItem[]) {
  for (const { brief } of items) {
    const { angle, fit, reason, evidence, note, opener } = brief;
    state.briefs[brief.id] = {
      ...(brief.recommendation_id ? { recommendation_id: brief.recommendation_id } : {}),
      ...(angle ? { angle } : {}),
      ...(fit ? { fit } : {}),
      ...(reason ? { reason } : {}),
      ...(evidence ? { evidence } : {}),
      ...(note ? { note } : {}),
      ...(opener ? { opener } : {}),
    };
  }
}
export function rememberSelection(
  state: SessionState,
  runId: string,
  query: string,
  result: Matched,
  items: MatchItem[],
) {
  const record: RunRecord = {
    id: runId,
    query,
    angles: Object.fromEntries(result.angles.map((a: Archetype) => [a.id, a.label])),
    goal: result.intent.goal,
    angleDefs: result.angles.map((a: Archetype) => ({
      id: a.id,
      label: clip(a.label, 30),
      criteria: a.criteria.map((c) => ({
        id: c.id,
        text: clip(c.text, 80),
        importance: c.importance,
      })),
    })),
    people: items.map(({ brief, pick, angle }) => ({
      id: brief.id,
      ...(brief.recommendation_id ? { recommendation_id: brief.recommendation_id } : {}),
      angle: angle.id,
      fit: pick.fit,
      coverage: coverage(pick, angle),
    })),
  };
  state.runs = [record, ...state.runs].slice(0, 5);
  state.seen = [...new Set([...state.seen, ...items.map((x) => x.brief.id)])].slice(-60);
  rememberBriefs(state, items);
}
