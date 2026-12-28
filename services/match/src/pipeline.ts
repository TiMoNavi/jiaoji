/**
 * 找人流水线（09 第 2 节）：意图理解 → 需求推理 → 多路召回 → 推理评估 → 校验 → 打分与曝光 → 呈现。
 * 模型和召回都从外部注入：本文件只做编排，便于用假模型做单元测试和评测。
 */
import { DEFAULT_EXPOSURE, decideExposure } from "./exposure";
import type { ExposureConfig, ExposureState } from "./exposure";
import { screenCard } from "./safety";
import { requestPreference, selectPicks } from "./score";
import type { SelectTrace } from "./score";
import { Intent } from "./types";
import { focusOnPhase, subjectOf } from "./phase-criteria";
import type {
  Archetype,
  CardFact,
  Judgment,
  MatchCard,
  MatchContext,
  ModelAccess,
  Pick,
  Verified,
} from "./types";
import {
  allowedCard,
  citedBothSides,
  interestFocus,
  interestsOnly,
  modelText,
  sharedInterestAngle,
  suggestsAbility,
  verifyJudgment,
  wantsCompanion,
} from "./verify";

export type Understood = { status: "ok"; intent: Intent } | { status: "clarify"; question: string };

export interface MatchModels {
  /** 收到的 query 已遮蔽联系方式 */
  understand(query: string, context?: MatchContext): Promise<Understood>;
  /** 带上提问人自己的资料，才知道“和你互补”“和你相似”该对照什么；返回的第一个角度是直接满足需求的人 */
  reason(
    intent: Intent,
    asker?: MatchCard,
    context?: MatchContext,
    query?: string,
  ): Promise<Archetype[]>;
  /** 按一个角度的判断标准评估一批候选人。batch 里的 alias 是临时编号；返回的 Judgment.candidate 必须是 alias */
  evaluate(
    intent: Intent,
    angle: Archetype,
    batch: readonly { alias: string; card: MatchCard }[],
    asker?: MatchCard,
    context?: MatchContext,
    query?: string,
  ): Promise<Judgment[]>;
}

export interface Recall {
  /** 先后次序由召回提供，未命中任何词的合格人选也须交给模型。 */
  candidates(
    intent: Intent,
    archetypes: readonly Archetype[],
    context: { askerId: string; exclude: ReadonlySet<string>; context?: MatchContext },
  ): Promise<{ card: MatchCard; archetype?: string }[]>;
}

export interface ExposureLedger extends ExposureState {
  /** 计数放在进程外的账本：读上面几个计数之前，先把这些人的取回来 */
  load?(userIds: readonly string[]): Promise<void>;
  /**
   * 记一次曝光。多实例共用的账本在这里原子地复核上限，返回实际记上的人；
   * 没返回值表示全部记上。
   */
  recordExposure(userIds: readonly string[], at: number): void | Promise<readonly string[]>;
}

export interface FindInput extends ModelAccess {
  askerId: string;
  /** 提问人自己的匹配卡。只传本场允许用于推荐且允许引用的部分。 */
  asker?: MatchCard;
  query: string;
  models: MatchModels;
  recall: Recall;
  ledger: ExposureLedger;
  now: number;
  config?: ExposureConfig;
  /** 同分打散，线上传 Math.random；评测和测试不传则可复现 */
  random?: () => number;
  batchSize?: number;
  /** 剔除画像中写给 AI 的指令，默认开启；仅评测用来对照关闭后的效果 */
  screenInstructions?: boolean;
  /** 进度回调（SSE） */
  progress?: (stage: "intent" | "reason" | "recall" | "evaluate" | "verify" | "done") => void;
}

export interface FindMetrics {
  candidates: number;
  /** 画像中带指令、被剔除事实的人数 */
  flagged: number;
  judged: number;
  batches: number;
  claims: { total: number; passed: number };
}

export type FindResult =
  | { status: "clarify"; question: string }
  | {
      status: "ok" | "empty";
      intent: Intent;
      /** 这次用到的角度和判断标准，展示时用来对照 */
      angles: Archetype[];
      picks: Pick[];
      /** 有没有人能直接解决；false 时只有“可能想认识”和“互补”的人 */
      solved: boolean;
      metrics: FindMetrics;
      /** 仅用于 match_runs；不得返回给提问人 */
      trace: SelectTrace[];
    };

function originalQuery(input: FindInput) {
  return input.context ? modelText(input.query, input.context) : undefined;
}

function myInterests(input: FindInput) {
  if (input.asker?.userId !== input.askerId) return undefined;
  return interestsOnly(input.asker, input);
}

function myCard(input: FindInput, intent: Intent) {
  if (input.context && input.asker?.userId !== input.askerId) return undefined;
  return allowedCard(input.asker, input, intent, input.query);
}

function isEvidence(fact: CardFact) {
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

async function recallCandidates(input: FindInput, intent: Intent, archetypes: Archetype[]) {
  // 不以用词决定能否评估。先按本次授权清洗原话，再核对当前是否暂停推荐。
  const recalled = await recallPool(input, intent, archetypes);
  const flagged: string[] = [];
  const primary = archetypes[0]!;
  const companion = archetypes.slice(1).find(sharedInterestAngle);
  const asker = myCard(input, intent);
  const ownInterests = myInterests(input);
  const screened = recalled.flatMap((item) => {
    const result =
      input.screenInstructions === false ? { card: item.card, flagged: [] } : screenCard(item.card);
    if (result.flagged.length > 0) flagged.push(item.card.userId);
    const assigned = archetypes.find((candidate) => candidate.id === item.archetype) ?? primary;
    const current = allowedCard(result.card, input);
    if (!current) return [];
    const shared = assigned !== primary && sharedInterestAngle(assigned);
    const onlyInterests = current.facts.every((fact) => fact.role === "interest");
    const secondary = shared ? assigned : onlyInterests ? companion : undefined;
    const hobby = secondary && ownInterests ? interestsOnly(current, input) : undefined;
    const angle = hobby && secondary ? secondary : shared ? primary : assigned;
    return [
      {
        card: hobby ?? focusCard(current, intent),
        angle,
        shared: Boolean(hobby),
        asker: hobby ? ownInterests : asker,
      },
    ];
  });
  await input.ledger.load?.(screened.map(({ card }) => card.userId));
  const available = screened.filter(
    ({ card }) => !decideExposure(card.userId, input.ledger, input.config),
  );
  return { screened: available, flagged };
}
type Candidates = Awaited<ReturnType<typeof recallCandidates>>["screened"];
async function evaluate(
  input: FindInput,
  intent: Intent,
  archetypes: Archetype[],
  screened: Candidates,
  batchSize: number,
) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new Error("每批人数必须是正整数");
  const items = screened.map((item, i) => ({ ...item, alias: `c${i + 1}` }));
  const byAlias = new Map(items.map((item) => [item.alias, item]));
  // 每个候选只对照自己所属角度的判断标准评估；同一角度的人分批
  const batches: { angle: Archetype; items: typeof items }[] = [];
  for (const angle of archetypes) {
    const mine = items.filter((item) => item.angle === angle);
    for (let i = 0; i < mine.length; i += batchSize) {
      batches.push({ angle, items: mine.slice(i, i + batchSize) });
    }
  }
  const assess = async (batch: (typeof batches)[number]) => {
    const first = batch.items[0]!;
    const rows = await input.models.evaluate(
      first.shared ? { ...intent, ...interestFocus, constraints: [] } : intent,
      batch.angle,
      batch.items.map(({ alias, card }) => ({ alias, card })),
      first.asker,
      input.context,
      first.shared ? undefined : originalQuery(input),
    );
    return rows.filter((row) => batch.items.some((item) => item.alias === row.candidate));
  };
  // 只限制每轮并发，不限制有机会参加评估的人数。
  const judged: Judgment[][] = [];
  for (let i = 0; i < batches.length; i += 4)
    judged.push(...(await Promise.all(batches.slice(i, i + 4).map(assess))));
  return { items, byAlias, batches, judged };
}

// 按每个判断复核角色。问“想认识做投资的人”时职业就是依据，但不能用它证明愿意出资。
function boundedJudgment(input: FindInput, item: Candidates[number], judgment: Judgment) {
  const candidate = item.card.userId;
  if (item.shared) return { ...judgment, candidate };
  const ids = new Set(item.card.facts.filter(isEvidence).map((fact) => fact.id));
  const criteria = new Map(item.angle.criteria.map((row) => [row.id, row.text]));
  const fits = judgment.fits.map((fit) => {
    const subject = criteria.get(fit.criterion) ?? "";
    if (![input.query, subject, fit.claim].some(suggestsAbility)) return fit;
    const facts = fit.facts.filter((id) => ids.has(id));
    if (!fit.level) return { ...fit, facts };
    // 标准和评语都可能把自述夸成能力。只保留确实引用的身份或近况，不能靠它认定直接满足。
    const quote = fit.quote.trim();
    const original = item.card.facts.find(
      (fact) =>
        (fact.role === "identity" || fact.role === "now") &&
        fit.facts.includes(fact.id) &&
        quote &&
        fact.text.includes(quote),
    );
    if (!original) return { ...fit, facts };
    return { ...fit, level: 1 as const, facts: [original.id], askerFacts: [], claim: "" };
  });
  const trust = judgment.credibility;
  const credibility = { ...trust, facts: trust.facts.filter((id) => ids.has(id)) };
  return { ...judgment, candidate, fits, credibility };
}

function verify(input: FindInput, evaluation: Awaited<ReturnType<typeof evaluate>>) {
  const { byAlias, judged } = evaluation;
  const ownInterests = myInterests(input);
  const sources = new Map<Verified, MatchCard>();
  const seen = new Set<string>();
  const verified = [];
  const claims = { total: 0, passed: 0 };
  for (const judgment of judged.flat()) {
    const item = byAlias.get(judgment.candidate);
    // 模型编造的编号、重复判断一律忽略
    if (!item || seen.has(item.alias)) continue;
    seen.add(item.alias);
    const { angle } = item;
    const asker = item.shared ? ownInterests : item.asker;
    const v = verifyJudgment(boundedJudgment(input, item, judgment), item.card, {
      ...(asker ? { asker } : {}),
      criteria: angle.criteria,
      isCitable: (fact: CardFact) => input.isCitable?.(fact, item.card) ?? true,
    });
    v.archetype = angle.id;
    claims.total += v.claims.total;
    claims.passed += v.claims.passed;
    if (item.shared && !citedBothSides(v)) continue;
    if (
      (input.context || !item.card.facts.some(isEvidence)) &&
      !v.fits.some((fit) => fit.level > 0 && fit.facts.length)
    )
      continue;
    sources.set(v, item.card);
    verified.push(v);
  }
  return { verified, sources, claims, seen };
}
async function select(
  input: FindInput,
  intent: Intent,
  archetypes: Archetype[],
  { verified, sources }: ReturnType<typeof verify>,
) {
  await input.ledger.load?.(verified.map((v) => v.candidate));
  const selected = selectPicks(verified, {
    angles: archetypes,
    context: input.context,
    preference: requestPreference(input.context, originalQuery(input) ?? "", intent),
    sources,
    state: input.ledger,
    ...(input.random ? { random: input.random } : {}),
    config: input.config ?? DEFAULT_EXPOSURE,
  });
  const accepted = await input.ledger.recordExposure(
    selected.picks.map((pick) => pick.userId),
    input.now,
  );
  // 别的实例在这一会儿里把某人推满了：这次不再展示他
  const kept = accepted && new Set(accepted);
  const picks = kept ? selected.picks.filter((pick) => kept.has(pick.userId)) : selected.picks;
  const solved = selected.solved && picks.some((pick) => pick.fit === "direct");
  const { trace } = selected;
  return { picks, solved, trace };
}

async function reason(input: FindInput, intent: Intent, subject?: string) {
  const angles = await input.models.reason(
    intent,
    myCard(input, intent),
    input.context,
    originalQuery(input),
  );
  return focusOnPhase(withCriteria(intent, angles), input.context, subject);
}

export async function find(input: FindInput): Promise<FindResult> {
  const { context, batchSize = 8, progress = () => {} } = input;

  progress("intent");
  const understood = await input.models.understand(modelText(input.query, context), context);
  if (understood.status === "clarify") return understood;
  const parsed = Intent.parse(understood.intent);
  const query = originalQuery(input) ?? "";
  const subject = subjectOf(query, context, parsed);
  const intent = subject ? { ...parsed, goal: query, requestScope: "topic" as const } : parsed;

  progress("reason");
  const archetypes = await reason(input, intent, subject);

  progress("recall");
  const { screened, flagged } = await recallCandidates(input, intent, archetypes);
  progress("evaluate");
  const evaluation = await evaluate(input, intent, archetypes, screened, batchSize);
  progress("verify");
  const result = verify(input, evaluation);
  const { picks, solved, trace } = await select(input, intent, archetypes, result);
  progress("done");
  return {
    status: picks.length > 0 ? "ok" : "empty",
    intent,
    angles: archetypes,
    picks,
    solved,
    metrics: {
      candidates: evaluation.items.length,
      flagged: flagged.length,
      judged: result.seen.size,
      batches: evaluation.batches.length,
      claims: result.claims,
    },
    trace,
  };
}

/** 模型没有给出判断标准时，退回一条“满足需求”的必须项；没有角度时补一个直接满足需求的角度 */
function withCriteria(intent: Intent, angles: Archetype[]): Archetype[] {
  const list =
    angles.length > 0
      ? angles
      : [{ id: "a1", label: "直接对口", description: intent.goal, concepts: [], criteria: [] }];
  return list.map((angle) => ({
    ...angle,
    criteria:
      angle.criteria.length > 0
        ? angle.criteria
        : [{ id: "c1", text: intent.goal, importance: "must" as const }],
  }));
}
