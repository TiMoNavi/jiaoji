import { decideExposure } from "./exposure";
import type { FindInput } from "./pipeline";
import { screenCard } from "./safety";
import type { Archetype, CardFact, Intent, MatchCard } from "./types";
import {
  allowedCard,
  interestsOnly,
  sharedInterestAngle,
  suggestsAbility,
  wantsCompanion,
} from "./verify";

export function myInterests(input: FindInput) {
  if (input.asker?.userId !== input.askerId) return undefined;
  return interestsOnly(input.asker, input);
}

export function myCard(input: FindInput, intent: Intent) {
  if (input.context && input.asker?.userId !== input.askerId) return undefined;
  return allowedCard(input.asker, input, intent, input.query);
}

export function isEvidence(fact: CardFact) {
  return fact.role === "offer" || fact.role === "evidence";
}

function focusCard(card: MatchCard, intent: Intent) {
  if (wantsCompanion(intent)) return card;
  const facts = card.facts.toSorted((a, b) => Number(isEvidence(b)) - Number(isEvidence(a)));
  return { ...card, facts };
}

async function recallPool(input: FindInput, intent: Intent, archetypes: Archetype[]) {
  const exclude = new Set([...intent.exclude, input.askerId]);
  return (
    await input.recall.candidates(intent, archetypes, {
      askerId: input.askerId,
      exclude,
      context: input.context,
    })
  ).filter(({ card }) => !exclude.has(card.userId));
}

interface Target {
  card: MatchCard;
  angle: Archetype;
  shared: boolean;
}

export interface Candidate extends Target {
  asker?: MatchCard;
}

function onlyInterests(card: MatchCard) {
  return card.facts.every((fact) => fact.role === "interest");
}

// 召回角度仅作补评线索。明确找能力但只写了兴趣时，独立核对双方爱好。
function targets(input: FindInput, intent: Intent, angles: Archetype[]) {
  const primary = angles[0]!;
  const others = angles.slice(1);
  const companion = others.find(sharedInterestAngle);
  const mine = myInterests(input);
  return (current: MatchCard, hint?: string) => {
    const main = { card: focusCard(current, intent), angle: primary, shared: false };
    const hobbyOnly = onlyInterests(current);
    const angle = others.find((entry) => entry.id === hint) ?? (hobbyOnly ? companion : undefined);
    if (!angle) return { main };
    if (!sharedInterestAngle(angle)) return { main, extra: { ...main, angle } };
    const card = mine && interestsOnly(current, input);
    if (!card) return { main };
    const extra = { card, angle, shared: true };
    if (hobbyOnly && suggestsAbility(input.query) && !wantsCompanion(intent))
      return { main: extra };
    return { main, extra };
  };
}

export async function planCandidates(input: FindInput, intent: Intent, angles: Archetype[]) {
  const recalled = await recallPool(input, intent, angles);
  const flagged = new Set<string>();
  const primary = new Map<string, Target>();
  const reserve = new Map<string, Target>();
  const assign = targets(input, intent, angles);
  for (const { card, archetype } of recalled) {
    const result = input.screenInstructions === false ? { card, flagged: [] } : screenCard(card);
    if (result.flagged.length) flagged.add(card.userId);
    const current = allowedCard(result.card, input);
    if (!current) continue;
    const { main, extra } = assign(current, archetype);
    const before = primary.get(card.userId);
    // 同一人有多个召回来源时，不能让先到的兴趣卡遮住有身份或经历的卡。
    if (!before || (onlyInterests(before.card) && !onlyInterests(main.card)))
      primary.set(card.userId, main);
    if (extra && !reserve.has(card.userId)) reserve.set(card.userId, extra);
  }
  return { primary: [...primary.values()], reserve, flagged: flagged.size };
}

// 补评时主评已经等待过模型。不能沿用当时的推荐状态、引用授权或发起人的兴趣。
export async function available(
  input: FindInput,
  intent: Intent,
  targets: Target[],
): Promise<Candidate[]> {
  if (!targets.length) return [];
  await input.ledger.load?.(targets.map(({ card }) => card.userId));
  const mine = myCard(input, intent);
  const hobbies = myInterests(input);
  return targets.flatMap((item) => {
    if (decideExposure(item.card.userId, input.ledger, input.config)) return [];
    const asker = item.shared ? hobbies : mine;
    const card = item.shared ? interestsOnly(item.card, input) : allowedCard(item.card, input);
    if (!card || (item.shared && !asker)) return [];
    return [{ ...item, card, asker }];
  });
}
