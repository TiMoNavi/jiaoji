import { canCite, usableFor } from "../../packages/policy/src/index";
import { blockFieldRoles } from "../../packages/schema/src/index";
import type { ProfileFact as Fact, FactRole } from "../../packages/schema/src/index";
import type { Event, Person, Phase } from "./data";

export type Claim = "forward" | "reverse" | "mutual" | "interest";
export type Reason = { claim: Claim; facts: string[] };
export type Pick = { id: string; reason: Reason };
export type Strategy = "A" | "B" | "C";
export type Signal = { fact: Fact; role: FactRole; value: string; concept: string };
export type Candidate = { id: string; base: number; fine: number; reasons: Reason[] };

const fields = new Map<string, ReturnType<typeof blockFieldRoles>>();
const asRole = (fact: Fact) => {
  if (!fields.has(fact.block)) fields.set(fact.block, blockFieldRoles(fact.block));
  return fields
    .get(fact.block)
    ?.find((field) => field.path === "title" && field.role === fact.role);
};

const canRank = (person: Person, fact: Fact) =>
  usableFor("match_rank", fact, {
    matchConsent: person.matchConsent,
    eventId: person.eventId,
  });

export function canQuote(person: Person, fact: Fact, reader: Person) {
  return (
    person.eventId === reader.eventId &&
    canCite(
      {
        kind: reader.id === person.id ? "owner" : "event",
        eventId: reader.eventId,
        userId: reader.id,
      },
      { sharedEvent: true },
      fact,
      { matchConsent: person.matchConsent, eventId: reader.eventId },
    )
  );
}

function compile(person: Person, event: Event) {
  const concepts = new Map(
    event.topics.flatMap(([offer, need]) => [
      [offer, offer],
      [need, offer],
    ]),
  );
  return person.profile.facts.flatMap((fact): Signal[] => {
    if (!asRole(fact) || !canRank(person, fact)) return [];
    const value = fact.data.title;
    if (typeof value !== "string") return [];
    return [{ fact, role: fact.role, value, concept: concepts.get(value) ?? value }];
  });
}

function terms(text: string) {
  const clean = text.toLowerCase().replace(/\s/gu, "");
  return new Set(
    clean.length === 1
      ? [clean]
      : Array.from(clean)
          .slice(1)
          .map((ch, i) => clean[i] + ch),
  );
}

function similarity(a: string, b: string) {
  if (a === b) return 1;
  const aa = terms(a);
  const bb = terms(b);
  const count = [...aa].filter((word) => bb.has(word)).length;
  return count / Math.sqrt(aa.size * bb.size || 1);
}

function applicable(signals: Signal[], phase: Phase) {
  return signals.filter(({ fact }) => !fact.data.phase || fact.data.phase === phase);
}

type Support = { claim: Exclude<Claim, "mutual">; a: Signal; b: Signal };

function supports(own: Signal[], other: Signal[], equivalent: (a: Signal, b: Signal) => boolean) {
  const matches: Support[] = [];
  for (const a of own) {
    for (const b of other) {
      if (!equivalent(a, b)) continue;
      if (a.role === "seek" && b.role === "offer") matches.push({ claim: "forward", a, b });
      if (a.role === "offer" && b.role === "seek") matches.push({ claim: "reverse", a, b });
      if (a.role === "interest" && ["interest", "seek"].includes(b.role)) {
        matches.push({ claim: "interest", a, b });
      }
      if (a.role === "seek" && b.role === "interest") matches.push({ claim: "interest", a, b });
    }
  }
  return matches;
}

function combine(matches: Support[]): Reason[] {
  const reasons = matches.map(({ claim, a, b }): Reason => ({
    claim,
    facts: [a.fact.id, b.fact.id],
  }));
  const forward = matches.find((match) => match.claim === "forward");
  const reverse = matches.find((match) => match.claim === "reverse");
  if (forward && reverse) {
    reasons.unshift({
      claim: "mutual",
      facts: [forward.a.fact.id, forward.b.fact.id, reverse.a.fact.id, reverse.b.fact.id],
    });
  }
  return reasons;
}

function features(id: string, left: Signal[], right: Signal[]): Candidate {
  const relationships = supports(left, right, (a, b) => a.concept === b.concept);
  const reasons = combine(relationships);
  const strengths: Record<Claim, number> = { mutual: 9, interest: 3, forward: 5, reverse: 2 };
  const fine = Math.max(0, ...reasons.map((reason) => strengths[reason.claim]));
  const request = left.find((signal) => signal.role === "seek");
  const bag = right.map((signal) => signal.value).join(" ");
  // Full-text overlap, a normalized concept vector, and a directional role cross.
  const lexical = request ? similarity(request.value, bag) : 0;
  const vector = request && right.some((signal) => request.concept === signal.concept) ? 1 : 0;
  const cross = relationships.some((support) => support.claim === "forward") ? 1 : 0;
  return { id, base: 1.5 * lexical + 0.7 * vector + 1.6 * cross, fine, reasons };
}

function poolForIndex(candidates: Candidate[]) {
  const coarse = candidates.toSorted((a, b) => b.base - a.base).slice(0, 14);
  const shared = candidates
    .filter((candidate) => candidate.reasons.some(({ claim }) => claim === "interest"))
    .slice(0, 6);
  const reverse = candidates
    .filter((candidate) =>
      candidate.reasons.some(({ claim }) => claim === "reverse" || claim === "mutual"),
    )
    .slice(0, 8);
  return [...new Map([...coarse, ...shared, ...reverse].map((c) => [c.id, c])).values()];
}

function blindMatches(
  event: Event,
  cards: ReadonlyMap<string, Signal[]>,
  viewer: Person,
  phase: Phase,
) {
  if (!viewer.blindOptIn || !viewer.matchConsent) return [];
  const concealed = (person: Person) =>
    applicable(cards.get(person.id) ?? [], phase).filter(
      ({ fact, role }) => role === "seek" && !fact.aiUse.includes("match_cite"),
    );
  const own = new Set(concealed(viewer).map(({ concept }) => concept));
  return event.people
    .filter(
      (candidate) =>
        candidate.id !== viewer.id &&
        candidate.blindOptIn &&
        concealed(candidate).some(({ concept }) => own.has(concept)),
    )
    .map(({ id }) => id);
}

export function compileEvent(event: Event) {
  const byId = new Map(event.people.map((person) => [person.id, person]));
  const cards = new Map(event.people.map((person) => [person.id, compile(person, event)]));
  const index = new Map<string, Candidate[]>();

  function visible(person: Person, phase: Phase, reader: Person) {
    return applicable(cards.get(person.id) ?? [], phase).filter(({ fact }) =>
      canQuote(person, fact, reader),
    );
  }

  function compare(viewer: Person, phase: Phase) {
    if (!viewer.matchConsent) return [];
    const left = visible(viewer, phase, viewer);
    return event.people
      .filter((person) => person.id !== viewer.id && person.matchConsent)
      .map((person) => features(person.id, left, visible(person, phase, viewer)));
  }

  function buildEdge(viewer: Person, phase: Phase) {
    index.set(`${viewer.id}/${phase}`, poolForIndex(compare(viewer, phase)));
  }

  function shortlist(strategy: Strategy, viewer: Person, phase: Phase) {
    if (strategy === "A")
      return compare(viewer, phase)
        .toSorted((a, b) => b.base - a.base)
        .slice(0, 12);
    if (strategy === "B") return compare(viewer, phase);
    return index.get(`${viewer.id}/${phase}`) ?? [];
  }

  function blind(viewer: Person, phase: Phase) {
    return blindMatches(event, cards, viewer, phase);
  }

  return { byId, visible, buildEdge, shortlist, blind };
}

export function order(candidates: Candidate[], exposure: ReadonlyMap<string, number>) {
  return candidates
    .filter(({ fine }) => fine > 0)
    .toSorted(
      (a, b) =>
        b.fine - a.fine || (exposure.get(a.id) ?? 0) - (exposure.get(b.id) ?? 0) || b.base - a.base,
    )
    .slice(0, 5)
    .map(({ id, reasons }): Pick => ({ id, reason: reasons[0]! }));
}
