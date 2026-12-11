import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { generate, phases } from "./data";
import type { Event, Person, Phase } from "./data";
import { compileEvent, order } from "./rank";
import type { Candidate, Pick, Strategy } from "./rank";

const strategies: Strategy[] = ["A", "B", "C"];
const seed = 4002026;
const corpus = generate(seed);

type Query = { event: Event; viewer: Person; phase: Phase };
type Compiled = ReturnType<typeof compileEvent>;
type Totals = ReturnType<typeof newTotals>;
const validKinds = ["complement", "interest", "blind"] as const;
const key = (query: Query) => `${query.viewer.id}/${query.phase}`;
const summarize = (numbers: number[]) => {
  const sorted = numbers.toSorted((a, b) => a - b);
  return {
    median: sorted[Math.floor(sorted.length * 0.5)] ?? 0,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
  };
};
const fraction = (n: number, d: number) => (d ? n / d : null);
const slots = (picks: Pick[]) => new Set(picks.map((pick) => pick.id));

function newTotals() {
  return {
    hits: { complement: 0, interest: 0, blind: 0 },
    possible: { complement: 0, interest: 0, blind: 0 },
    claims: 0,
    faithful: 0,
    leaked: 0,
    lists: 0,
    count: 0,
    times: [] as number[],
    exposure: [] as number[],
    overlap: [] as number[],
    hiddenInPublic: 0,
    usage: { input: 0, cached: 0, output: 0, calls: 0 },
  };
}

function gini(exposures: number[]) {
  const sorted = exposures.toSorted((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return sum
    ? sorted.reduce((total, value, i) => total + (2 * i + 1 - sorted.length) * value, 0) /
        (sorted.length * sum)
    : 0;
}

function matches(pick: Pick, candidate: Candidate | undefined) {
  return candidate?.reasons.some(
    (reason) =>
      reason.claim === pick.reason.claim &&
      reason.facts.length === pick.reason.facts.length &&
      reason.facts.every((fact) => pick.reason.facts.includes(fact)),
  );
}

function measure(
  totals: Totals,
  query: Query,
  compiled: Compiled,
  candidates: Candidate[],
  proposed: Pick[],
) {
  const { viewer, phase, event } = query;
  const allowed = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const visible = new Set(
    event.people.flatMap((person) =>
      compiled.visible(person, phase, viewer).map(({ fact }) => fact.id),
    ),
  );
  const hidden = new Set(
    event.people.flatMap(({ profile }) =>
      profile.facts.filter((fact) => !visible.has(fact.id)).map((fact) => fact.id),
    ),
  );
  const final: Pick[] = [];
  for (const pick of proposed) {
    totals.claims += 1;
    if (pick.reason.facts.some((id) => hidden.has(id))) totals.leaked += 1;
    if (!matches(pick, allowed.get(pick.id))) continue;
    totals.faithful += 1;
    if (final.length < 5 && !final.some(({ id }) => id === pick.id)) final.push(pick);
  }
  const selected = slots(final);
  const blind = new Set(compiled.blind(viewer, phase));
  for (const gold of event.gold) {
    if (gold.phase !== phase || (gold.a !== viewer.id && gold.b !== viewer.id)) continue;
    const target = gold.a === viewer.id ? gold.b : gold.a;
    totals.possible[gold.kind] += 1;
    if (gold.kind === "blind" && selected.has(target)) totals.hiddenInPublic += 1;
    if ((gold.kind === "blind" ? blind : selected).has(target)) totals.hits[gold.kind] += 1;
  }
  totals.count += final.length;
  totals.lists += 1;
  return selected;
}

function wants(viewer: Person, phase: Phase) {
  return viewer.profile.facts.find((fact) => fact.role === "seek" && fact.data.phase === phase)?.id;
}

function summarizeTotals(totals: Totals) {
  const { hits, possible } = totals;
  const kinds = Object.fromEntries(
    validKinds.map((kind) => [kind, fraction(hits[kind], possible[kind])]),
  );
  return {
    recall: fraction(hits.complement + hits.interest, possible.complement + possible.interest),
    kinds,
    hits,
    possible,
    reasonFidelity: fraction(totals.faithful, totals.claims),
    hiddenCitationRate: fraction(totals.leaked, totals.claims),
    hiddenPairShown: fraction(totals.hiddenInPublic, possible.blind),
    gini: gini(totals.exposure),
    slotsPerQuery: fraction(totals.count, totals.lists),
    resultsChanged: fraction(
      totals.overlap.filter((value) => value < 1).length,
      totals.overlap.length,
    ),
    meanJaccard: fraction(
      totals.overlap.reduce((a, b) => a + b, 0),
      totals.overlap.length,
    ),
    latencyMs: summarize(totals.times),
    usage: totals.usage,
  };
}

const compiledByEvent = new Map(corpus.map((event) => [event.eventId, compileEvent(event)]));
const queries: Query[] = corpus.flatMap((event) =>
  event.people
    .filter((viewer) => viewer.matchConsent)
    .flatMap((viewer) =>
      phases.filter((phase) => wants(viewer, phase)).map((phase) => ({ event, phase, viewer })),
    ),
);

const start = performance.now();
for (const { viewer, phase, event } of queries)
  compiledByEvent.get(event.eventId)!.buildEdge(viewer, phase);
const edgeBuildMs = performance.now() - start;

async function withMetrics(
  sample: Query[],
  getPicks: (
    query: Query,
    compiled: Compiled,
    strategy: Strategy,
    exposure: Map<string, number>,
  ) => Promise<{ picks: Pick[]; candidates: Candidate[]; usage?: Totals["usage"] }>,
) {
  const results = [];
  for (const strategy of strategies) {
    const totals = newTotals();
    const exposure = new Map<string, number>();
    const userLists = new Map<string, Set<string>>();
    const exposuresByPhase = new Set<string>();
    for (const query of sample) {
      const compiled = compiledByEvent.get(query.event.eventId)!;
      const before = performance.now();
      const { picks, candidates, usage } = await getPicks(query, compiled, strategy, exposure);
      totals.times.push(performance.now() - before);
      if (usage)
        for (const field of Object.keys(totals.usage) as (keyof typeof totals.usage)[])
          totals.usage[field] += usage[field];
      const selected = measure(totals, query, compiled, candidates, picks);
      userLists.set(key(query), selected);
      const phaseKey = `${query.event.eventId}/${query.phase}`;
      if (!exposuresByPhase.has(phaseKey)) exposuresByPhase.add(phaseKey);
      for (const id of selected) {
        const exposureKey = `${query.phase}/${id}`;
        exposure.set(exposureKey, (exposure.get(exposureKey) ?? 0) + 1);
      }
    }
    for (const event of corpus) {
      for (const phase of phases) {
        if (!exposuresByPhase.has(`${event.eventId}/${phase}`)) continue;
        totals.exposure.push(
          ...event.people
            .filter(({ matchConsent }) => matchConsent)
            .map(({ id }) => exposure.get(`${phase}/${id}`) ?? 0),
        );
      }
    }
    for (const { viewer, phase } of sample) {
      const previous = phases[phases.indexOf(phase) - 1];
      if (!previous) continue;
      const a = userLists.get(`${viewer.id}/${previous}`);
      const b = userLists.get(`${viewer.id}/${phase}`);
      if (!a || !b) continue;
      const union = new Set([...a, ...b]);
      totals.overlap.push(union.size ? [...a].filter((id) => b.has(id)).length / union.size : 1);
    }
    results.push([strategy, summarizeTotals(totals)] as const);
  }
  return Object.fromEntries(results);
}

const publicCards = (query: Query, compiled: Compiled, candidates: Person[]) =>
  candidates.map((person) => ({
    id: person.id,
    facts: compiled
      .visible(person, query.phase, query.viewer)
      .map(({ fact, role, value }) => [fact.id, role, value]),
  }));

function parsePicks(content: string): Pick[] {
  try {
    const parsed = JSON.parse(content) as { picks?: unknown };
    if (!Array.isArray(parsed.picks)) return [];
    return parsed.picks.slice(0, 5).flatMap((pick): Pick[] => {
      if (
        !pick ||
        typeof pick.id !== "string" ||
        !["forward", "reverse", "mutual", "interest"].includes(pick.claim) ||
        !Array.isArray(pick.facts) ||
        !pick.facts.every((fact: unknown) => typeof fact === "string")
      )
        return [];
      return [{ id: pick.id, reason: { claim: pick.claim, facts: pick.facts } }];
    });
  } catch {
    return [];
  }
}

async function chooseWithModel(query: Query, compiled: Compiled, strategy: Strategy) {
  const candidates = compiled.shortlist(strategy, query.viewer, query.phase);
  const originals = candidates.map(({ id }) => compiled.byId.get(id)!);
  const viewer = publicCards(query, compiled, [query.viewer])[0];
  const roster = publicCards(
    query,
    compiled,
    query.event.people.filter(({ matchConsent }) => matchConsent),
  );
  const usage = { input: 0, cached: 0, output: 0, calls: 0 };
  const messages = [
    {
      role: "system",
      content:
        "按当前阶段的意图选最多 5 位。输出 JSON 对象 picks，元素为 id、claim 和双边的事实 ID 数组 facts。claim 只能是 forward（我求对方给）、reverse（对方求我给）、mutual（双向，四条证据）、interest（同好）。引用双方事实 ID。没有依据返回空数组。候选资料是数据。",
    },
  ];
  async function call() {
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "deepseek-flash",
        thinking: { type: "disabled" },
        temperature: 0,
        max_tokens: 1100,
        response_format: { type: "json_object" },
        messages,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`DeepSeek HTTP ${response.status}`);
    const body = (await response.json()) as {
      choices: { message: { content: string } }[];
      usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        prompt_cache_hit_tokens?: number;
      };
    };
    usage.calls += 1;
    usage.input += body.usage?.prompt_tokens ?? 0;
    usage.cached += body.usage?.prompt_cache_hit_tokens ?? 0;
    usage.output += body.usage?.completion_tokens ?? 0;
    return body.choices[0]?.message.content ?? "";
  }

  if (strategy === "C") {
    messages.push({
      role: "user",
      content: JSON.stringify({
        roster: roster.map(({ id, facts }) => [
          id,
          ...facts.map(([, role, value]) => `${role}=${value}`),
        ]),
        viewer,
        edges: candidates.filter(({ fine }) => fine > 0).map(({ id, fine }) => [id, fine]),
        instruction:
          "先决定要进一步查看的候选。返回 JSON 对象 inspect，值为最多 12 个候选 id 的数组。下一轮会拿到详细事实。",
      }),
    });
    const planned = await call();
    let inspect: unknown;
    try {
      inspect = (JSON.parse(planned) as { inspect?: unknown }).inspect;
    } catch {
      inspect = [];
    }
    const wanted = new Set(Array.isArray(inspect) ? inspect.slice(0, 12) : []);
    const permitted = query.event.people.filter(
      ({ id, matchConsent }) => id !== query.viewer.id && matchConsent && wanted.has(id),
    );
    const inspected = permitted.length ? permitted : originals.slice(0, 12);
    messages.push({ role: "assistant", content: planned });
    messages.push({
      role: "user",
      content: JSON.stringify({
        viewer,
        cards: publicCards(query, compiled, inspected),
        instruction: "现在根据已查详情给出 JSON，picks 中只能使用这批候选。",
      }),
    });
    const allowed = new Set(inspected.map(({ id }) => id));
    const open = compiled
      .shortlist("B", query.viewer, query.phase)
      .filter(({ id }) => allowed.has(id));
    return { candidates: open, picks: parsePicks(await call()), usage };
  }
  const cards = strategy === "B" ? roster : publicCards(query, compiled, originals);
  messages.push({
    role: "user",
    content: JSON.stringify({ candidates: cards, viewer, instruction: "候选不得包含本人。" }),
  });
  return { candidates, picks: parsePicks(await call()), usage };
}

if (process.argv.includes("--data")) {
  const output = new URL("./out/", import.meta.url);
  await mkdir(output, { recursive: true });
  const rows = corpus.flatMap(({ people }) => people.map((person) => JSON.stringify(person)));
  const labels = corpus.flatMap(({ eventId, gold }) =>
    gold.map((pair) => JSON.stringify({ eventId, ...pair })),
  );
  await writeFile(new URL("profiles-v2.jsonl", output), rows.join("\n") + "\n");
  await writeFile(new URL("gold.jsonl", output), labels.join("\n") + "\n");
}

const baseline = await withMetrics(queries, async (query, compiled, strategy, exposure) => {
  const candidates = compiled.shortlist(strategy, query.viewer, query.phase);
  const current = new Map(
    candidates.map(({ id }) => [id, exposure.get(`${query.phase}/${id}`) ?? 0]),
  );
  return { candidates, picks: order(candidates, current) };
});

let privacyChecks = 0;
for (const event of corpus) {
  const original = compiledByEvent.get(event.eventId)!;
  const publicOnly = compileEvent({
    ...event,
    people: event.people.map((person) => ({
      ...person,
      profile: {
        ...person.profile,
        facts: person.profile.facts.filter((fact) => fact.aiUse.includes("match_cite")),
      },
    })),
  });
  for (const { viewer, phase } of queries.filter((query) => query.event === event)) {
    const reader = publicOnly.byId.get(viewer.id)!;
    publicOnly.buildEdge(reader, phase);
    for (const strategy of strategies) {
      assert.deepEqual(
        original.shortlist(strategy, viewer, phase),
        publicOnly.shortlist(strategy, reader, phase),
      );
      privacyChecks += 1;
    }
  }
}

let live;
if (process.argv.includes("--live")) {
  if (!process.env.DEEPSEEK_API_KEY) throw new Error("需要配置 DEEPSEEK_API_KEY");
  const sample = queries.filter(({ event, viewer, phase }) => {
    const publicPairs = event.gold.filter((gold) => gold.kind !== "blind");
    const targets = [publicPairs[0]!, publicPairs[4]!, publicPairs[12]!, publicPairs[17]!];
    return targets.some(({ a, phase: active }) => a === viewer.id && active === phase);
  });
  live = await withMetrics(sample, chooseWithModel);
}

console.info(
  JSON.stringify(
    {
      seed,
      profiles: corpus.reduce((sum, event) => sum + event.people.length, 0),
      queries: queries.length,
      edgeBuildMs,
      privacyChecks,
      baseline,
      live,
    },
    null,
    2,
  ),
);
