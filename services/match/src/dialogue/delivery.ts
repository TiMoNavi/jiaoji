import type { PersonBrief } from "@jiaoji/schema";
import { deliver } from "../discovery/delivery";
import { forDialogue, pair, type Pool, type Search } from "../discovery/direction";
import { candidates, type Ranked } from "../discovery/ranking";
import { recheckPair } from "../evidence";
import { authorized } from "../evidence/authorization";
import { redactForModel } from "../safety";
import { MatchError } from "../service/results";
import { approvedFields, photoForBrief } from "../service/brief-view";
import type { DialogueDelivery, RunRecord } from "../service/types";
import { matchContext, type MatchCard } from "../types";
import { modelFact } from "../verify";
import { expired, gatherDialogue, type Dialogue } from "./access";

type Batch = { search: Search; ranked: Ranked[]; pool: Pool };

async function plan(scope: Dialogue, cards: MatchCard[], query?: string): Promise<Batch> {
  const { policy, frame, owner } = scope;
  const intent = query === undefined ? undefined : redactForModel(query);
  const search = forDialogue(frame, owner.conversationId, intent);
  const excluded = await policy.journal.excluded(frame.actor, frame.event.id, search.key);
  const pool = await gatherDialogue(scope, cards);
  const present = new Set(
    cards.filter((card) => card.eventId === frame.event.id).map((card) => card.userId),
  );
  const ranked = candidates(pool, search, excluded).filter((item) => present.has(item.userId));
  return { search, ranked, pool };
}

// 只给本次找人回答带原话。简卡短理由可能有改写，不能把它当作本人说过的话。
function answerQuote({ pool, search, ranked }: Batch, brief: PersonBrief | undefined) {
  if (!brief) return {};
  const { id } = brief;
  const profile = pool.frame.people.get(id);
  const selected = ranked.find((row) => row.userId === id);
  if (!profile || !selected) return {};
  const proof = recheckPair(pair(pool, search, id), selected.snapshot);
  if (!proof) return {};
  const context = matchContext(pool.frame.event);
  const facts = authorized(profile).quotable.filter(
    (fact) => fact.text.length <= 200 && modelFact(fact, context)?.text === fact.text,
  );
  const fragment = brief.evidence;
  const sources = fragment ? facts.filter((fact) => fact.text.includes(fragment)) : [];
  const cited =
    sources.find((fact) => fact.text === fragment) ??
    (sources.length === 1 ? sources[0] : undefined);
  const fact = cited ?? facts.find((item) => proof.fact_ids.includes(item.id));
  return fact ? { evidence: fact.text } : {};
}

async function descriptions(
  scope: Dialogue,
  batch: Batch,
  selected: Ranked[],
  byId?: Map<string, PersonBrief>,
) {
  const { policy, frame, state } = scope;
  const current = await deliver(policy, frame, batch.search, selected);
  if (current.length !== selected.length) expired();
  const result: PersonBrief[] = [];
  for (const { id, display_name, reason, recommendation_id, card } of current) {
    const brief = byId?.get(id);
    const extra = { reason, recommendation_id };
    if (batch.search.intent !== undefined) {
      state.recommendationIntents ??= {};
      state.recommendationIntents[recommendation_id] = batch.search.intent;
    }
    state.briefs[id] = extra;
    scope.touched.add(id);
    result.push({
      id,
      name: display_name.slice(0, 40),
      ...approvedFields(frame.people.get(id), matchContext(frame.event)),
      ...answerQuote(batch, brief),
      ...(brief?.angle ? { angle: brief.angle } : {}),
      ...(brief?.fit ? { fit: brief.fit } : {}),
      ...photoForBrief(display_name, frame.event.id, frame.people.get(id)?.pub_no, card?.avatar),
      ...extra,
    });
  }
  state.seen = [...new Set([...state.seen, ...result.map((person) => person.id)])];
  return result;
}

async function browse(
  scope: Dialogue,
  cards: MatchCard[],
  input: Parameters<DialogueDelivery["browse"]>[1],
) {
  const intent = [input.tag, input.text].filter(Boolean).join(" ") || undefined;
  const batch = await plan(scope, cards, intent);
  const { policy, frame } = scope;
  const pool = batch.ranked.slice(input.offset);
  if (!pool.length) return { people: [], total: batch.ranked.length };
  const result = await policy.claim({
    viewerId: frame.actor,
    eventId: frame.event.id,
    at: +policy.clock(),
    surface: "dialogue",
    limit: Math.min(4, input.limit),
    candidates: pool.map((row) => ({ userId: row.userId, tier: row.priority })),
  });
  if (result.unavailable) throw new MatchError("暂时无法核对推荐设置，请稍后再试");
  const selected = pool
    .filter((item) => result.ids.includes(item.userId))
    .slice(0, Math.min(input.limit, 4));
  const people = await descriptions(scope, batch, selected);
  return { people, total: batch.ranked.length };
}

async function react(scope: Dialogue, run: RunRecord, ids: string[], kind: string) {
  const { frame, owner, policy, state } = scope;
  const intent = redactForModel(run.query);
  const sessionId = owner.conversationId;
  const ranked = state.runs.flatMap((record) => record.people);
  const targets = ids.map((targetId) => {
    const recommendationId = run.people.find((entry) => entry.id === targetId)?.recommendation_id;
    const targetAdmissionId = frame.admissions.get(targetId);
    if (
      !targetAdmissionId ||
      !recommendationId ||
      state.recommendationIntents?.[recommendationId] !== intent ||
      ranked.filter((entry) => entry.recommendation_id === recommendationId).length !== 1
    )
      expired();
    return { targetId, targetAdmissionId, recommendationId };
  });
  await policy.journal.reactDialogue({
    viewerId: frame.actor,
    eventId: frame.event.id,
    viewerAdmissionId: frame.admissionId,
    sessionId,
    directionKey: forDialogue(frame, sessionId, intent).key,
    targets,
    reaction: kind === "known" || kind === "interested" ? kind : "skip",
  });
}

/** 先保留双向、单向、同好的优先级。同级沿用本轮证据排序，不能退回名单顺序。 */
function withPriority(batch: Batch, briefs: PersonBrief[]) {
  const approved = new Map(batch.ranked.map((row) => [row.userId, row]));
  const byId = new Map(briefs.map((brief) => [brief.id, brief]));
  if (byId.size !== briefs.length) expired();
  const selected = briefs.map(({ id }) => approved.get(id) ?? expired());
  return { byId, selected: selected.sort((left, right) => right.priority - left.priority) };
}

export function delivery(scope: Dialogue): DialogueDelivery {
  let batch: Batch | undefined;
  return {
    briefFields: (id) =>
      approvedFields(scope.frame.people.get(id), matchContext(scope.frame.event)),
    async filter(cards, query) {
      batch = await plan(scope, cards, query);
      const pool = new Map(cards.map((card) => [card.userId, card]));
      return batch.ranked.map((item) => {
        scope.touched.add(item.userId);
        return pool.get(item.userId)!;
      });
    },
    async confirm(briefs, query) {
      if (!batch || batch.search.intent !== redactForModel(query)) expired();
      const { byId, selected } = withPriority(batch, briefs);
      return descriptions(scope, batch, selected, byId);
    },
    browse: (cards, input) => browse(scope, cards, input),
    react: (run, ids, kind) => react(scope, run, ids, kind),
  };
}
