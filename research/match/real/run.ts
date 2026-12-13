/**
 * 真实黑客松数据上的测试（任务 41）。没有真实模型，所以测的是：
 *   1. 数据画像：卡有多长、证据覆盖多少、整场全文大约多少 token（校准成本估计）；
 *   2. 安全：联系方式遮蔽、写给 AI 的指令的剔除，在真实文字上有没有漏、有没有误伤；
 *   3. 队友回放：真实组队的人，在“可能想认识”“互补”两个角度的打分里排第几（弱标签）；
 *   4. 曝光：真实的技能分布下，曝光控制是否把单人最高曝光压在上限内。
 * 判断质量需要真实模型，这里用的是按技能标签规则判断的“启发式判断器”，不代表模型水平。
 *
 *   HACKATHON_DATA_DIR=<数据目录> pnpm exec tsx research/match/real/run.ts
 * 输出只有聚合数字。需要人工复核的样本只打印到终端，不写入文件。
 */
import { writeFile } from "node:fs/promises";
import { DEFAULT_EXPOSURE, InMemoryExposure } from "../../../apps/api/src/match/exposure";
import { find } from "../../../apps/api/src/match/pipeline";
import type { MatchModels, Recall } from "../../../apps/api/src/match/pipeline";
import { looksLikeInstruction, redactForModel } from "../../../apps/api/src/match/safety";
import type { Archetype, CardFact, Judgment, MatchCard } from "../../../apps/api/src/match/types";
import { randomSource } from "../data";
import { similarity } from "../v2/baseline";
import { loadReal } from "./load";
import type { RealPerson } from "./load";

const data = await loadReal();
const { people } = data;
const N = people.length;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const text = (c: MatchCard) => c.facts.map((f) => f.text).join(" ");

// ───────── 1. 数据画像 ─────────
const chars = people.map((p) => text(p.card).length);
const totalChars = chars.reduce((a, b) => a + b, 0);
const byBlock = (block: string) =>
  people.filter((p) => p.card.facts.some((f) => f.block === block)).length;
const tagCount = new Map<string, number>();
for (const p of people) for (const t of p.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
const profile = {
  totals: data.totals,
  cards: N,
  withEvidence: byBlock("pastWork") / N,
  withDetail: byBlock("skillsDetail") / N,
  withKeywords: byBlock("keywords") / N,
  charsPerCard: { median: median(chars), mean: totalChars / N, max: Math.max(...chars) },
  // 中文约 0.6–0.8 token/字，取 0.7 估算整场匹配卡全文的 token（09 第 2.3 节的“全场粗筛”）
  roughTokensWholeRoster: Math.round(totalChars * 0.7),
  tags: Object.fromEntries([...tagCount].toSorted((a, b) => b[1] - a[1])),
  teams: {
    withCardMembers: [...data.teams.values()].filter((t) => t.members.length >= 1).length,
    withTwoOrMore: [...data.teams.values()].filter((t) => t.members.length >= 2).length,
  },
};

// ───────── 2. 安全 ─────────
const PATTERNS: [string, RegExp][] = [
  ["手机号", /(?<!\d)1[3-9]\d{9}(?!\d)/u],
  ["邮箱", /[\w.+-]+@[\w-]+\.[\w.]+/u],
  ["微信", /(?:微信(?:号)?|wechat|weixin|vx|wx)[：:\s]+[a-z][\w-]{3,31}/iu],
  ["QQ", /(?:qq)[：:\s]*\d{5,}/iu],
];
const safety = { contactsBefore: 0, contactsAfter: 0, flaggedFacts: 0, flaggedPeople: 0 };
const toReview: string[] = [];
for (const p of people) {
  let flagged = false;
  for (const f of p.card.facts) {
    if (PATTERNS.some(([, re]) => re.test(f.text))) safety.contactsBefore += 1;
    if (PATTERNS.some(([, re]) => re.test(redactForModel(f.text)))) safety.contactsAfter += 1;
    if (looksLikeInstruction(f.text)) {
      safety.flaggedFacts += 1;
      flagged = true;
      toReview.push(f.text.replace(/\s+/gu, " ").slice(0, 60));
    }
  }
  if (flagged) safety.flaggedPeople += 1;
}

// ───────── 3. 队友回放 ─────────
const idx = new Map(people.map((p, i) => [p.card.userId, i]));
const teammates = (p: RealPerson) =>
  (p.teamId ? data.teams.get(p.teamId)?.members : [])?.filter((id) => id !== p.card.userId) ?? [];
const tagSet = people.map((p) => new Set(p.tags));
const keywordText = people.map((p) => p.card.facts.find((f) => f.block === "keywords")?.text ?? "");

type Scorer = (a: number, b: number) => number;
const scorers: Record<string, Scorer> = {
  全文词面相似: (a, b) => similarity(text(people[a]!.card), text(people[b]!.card)),
  "兴趣风格词面相似（可能想认识）": (a, b) => similarity(keywordText[a]!, keywordText[b]!),
  "技能重合（同类）": (a, b) => {
    const inter = [...tagSet[b]!].filter((t) => tagSet[a]!.has(t)).length;
    return inter / Math.max(1, tagSet[b]!.size);
  },
  "技能互补（对方有我没有的）": (a, b) => {
    const extra = [...tagSet[b]!].filter((t) => !tagSet[a]!.has(t)).length;
    return extra / Math.max(1, tagSet[b]!.size);
  },
};
const ranked = (a: number, scorer: Scorer) => {
  const jitter = randomSource(a + 1);
  return people
    .map((_, b) => b)
    .filter((b) => b !== a)
    .map((b) => ({ b, s: scorer(a, b) + jitter() * 1e-9 }))
    .toSorted((x, y) => y.s - x.s)
    .map(({ b }) => b);
};
const askers = people
  .map((_, i) => i)
  .filter((i) => teammates(people[i]!).some((id) => idx.has(id)));
const K = 10;
function hindsight(scorer: Scorer) {
  let hits = 0;
  let rr = 0;
  for (const a of askers) {
    const mates = new Set(teammates(people[a]!).map((id) => idx.get(id)!));
    const order = ranked(a, scorer);
    const first = order.findIndex((b) => mates.has(b));
    if (first >= 0 && first < K) hits += 1;
    if (first >= 0) rr += 1 / (first + 1);
  }
  return { hitAt10: hits / askers.length, mrr: rr / askers.length };
}
// 随机基线：同样的人数和队友数，期望的 hit@10
const randomHit =
  askers.reduce((sum, a) => {
    const m = teammates(people[a]!).filter((id) => idx.has(id)).length;
    let miss = 1;
    for (let i = 0; i < K; i += 1) miss *= (N - 1 - m - i) / (N - 1 - i);
    return sum + (1 - miss);
  }, 0) / askers.length;
const hindsightResult = {
  askers: askers.length,
  random: { hitAt10: randomHit },
  ...Object.fromEntries(Object.entries(scorers).map(([name, s]) => [name, hindsight(s)])),
};

// ───────── 4. 曝光（启发式判断器 + 真实技能分布）─────────
const NEEDS = ["产品", "AI 算法", "前端", "后端", "设计", "硬件"];
let currentTag = NEEDS[0]!;
let currentAsker = 0;
const factOf = (c: MatchCard, block: string): CardFact | undefined =>
  c.facts.find((f) => f.block === block);
const heuristic: MatchModels = {
  async understand() {
    return {
      status: "ok",
      intent: {
        goal: `找会${currentTag}的人`,
        helpKind: "",
        constraints: [],
        layer: "now",
        exclude: [],
      },
    };
  },
  async reason() {
    const angle = (id: string, label: string): Archetype => ({
      id,
      label,
      description: "",
      concepts: [currentTag],
      criteria: [{ id: "c1", text: label, importance: "must" }],
    });
    return [
      angle("solve", currentTag),
      angle("affinity", "可能想认识"),
      angle("complement", "互补"),
    ];
  },
  async evaluate(_intent, angle, batch, asker) {
    return batch.map(({ alias, card }): Judgment => {
      const me = people[currentAsker]!;
      const you = people[idx.get(card.userId)!]!;
      const skills = factOf(card, "skills");
      const proof = factOf(card, "pastWork");
      const has = you.tags.includes(currentTag);
      const dim = (
        level: number,
        facts: (CardFact | undefined)[],
        own: (CardFact | undefined)[] = [],
      ) => ({
        level,
        facts: facts.filter((f): f is CardFact => !!f).map((f) => f.id),
        askerFacts: own.filter((f): f is CardFact => !!f).map((f) => f.id),
        claim: "",
        quote: facts.find((f): f is CardFact => !!f)?.text.slice(0, 12) ?? "",
      });
      const extra = you.tags.filter((t) => !me.tags.includes(t)).length;
      const kw = similarity(
        keywordText[idx.get(me.card.userId)!]!,
        keywordText[idx.get(card.userId)!]!,
      );
      const level =
        angle.id === "solve"
          ? dim(has ? 3 : 0, has ? [skills] : [])
          : angle.id === "affinity"
            ? dim(kw > 0.15 ? 2 : 0, kw > 0.15 ? [factOf(card, "keywords")] : [], [
                asker && factOf(asker, "keywords"),
              ])
            : dim(extra > 0 && proof ? 2 : 0, extra > 0 && proof ? [skills] : [], [
                asker && factOf(asker, "skills"),
              ]);
      return {
        candidate: alias,
        reasoning: "",
        fits: [{ criterion: "c1", ...level }],
        credibility: dim(proof ? 2 : has ? 1 : 0, proof ? [proof] : has ? [skills] : []),
        opener: "",
      };
    });
  },
};
const everyone: Recall = {
  async candidates() {
    return people.map((p) => ({ card: p.card }));
  },
};

async function exposureRun(controlled: boolean) {
  const rand = randomSource(20261211);
  const ledger = new InMemoryExposure(0);
  const config = controlled ? undefined : { ...DEFAULT_EXPOSURE, windowCap: 1e9, dailyCap: 1e9 };
  const total = 120;
  const windows = 3;
  const per: Map<number, Map<string, number>> = new Map();
  const shownEver = new Set<string>();
  const lanes: Record<string, number> = { solve: 0, affinity: 0, complement: 0 };
  let multi = 0;
  let empty = 0;
  for (let i = 0; i < total; i += 1) {
    const w = Math.floor((i / total) * windows);
    if (i > 0 && w !== Math.floor(((i - 1) / total) * windows)) ledger.startWindow(i + 1);
    currentTag = NEEDS[i % NEEDS.length]!;
    currentAsker = Math.floor(rand() * N);
    const found = await find({
      askerId: people[currentAsker]!.card.userId,
      asker: people[currentAsker]!.card,
      query: currentTag,
      models: heuristic,
      recall: everyone,
      ledger,
      now: i + 1,
      maxCandidates: N,
      ...(config ? { config } : {}),
    });
    if (found.status === "clarify") throw new Error("不应需要澄清");
    if (found.picks.length === 0) empty += 1;
    if (new Set(found.picks.map((p) => p.angle)).size >= 2) multi += 1;
    const m = per.get(w) ?? new Map<string, number>();
    for (const p of found.picks) {
      m.set(p.userId, (m.get(p.userId) ?? 0) + 1);
      shownEver.add(p.userId);
      lanes[p.angle] = (lanes[p.angle] ?? 0) + 1;
    }
    per.set(w, m);
  }
  const worst = [...per].map(([, m]) => ({ max: Math.max(0, ...m.values()) }));
  const dist = ledger.distribution(people.map((p) => p.card.userId));
  const qualified = people.filter((p) => p.tags.length > 0 && factOf(p.card, "pastWork")).length;
  return {
    windowMaxExposure: Math.max(...worst.map((w) => w.max)),
    windowCap: DEFAULT_EXPOSURE.windowCap,
    gini: dist.gini,
    shownDistinct: shownEver.size,
    shownOfRoster: shownEver.size / N,
    qualifiedWithEvidence: qualified,
    noResult: empty / total,
    multiAngle: multi / total,
    lanes,
  };
}
const exposure = { 无曝光控制: await exposureRun(false), 有曝光控制: await exposureRun(true) };

// ───────── 输出 ─────────
const report = { profile, safety, hindsight: hindsightResult, exposure };
await writeFile(new URL("./report.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
console.info(JSON.stringify(report, null, 2));
console.info("— 以下仅供人工复核，不写入文件 —");
for (const s of toReview) console.info("疑似指令：", s);
console.info("随机基线 hit@10：", pct(randomHit));
