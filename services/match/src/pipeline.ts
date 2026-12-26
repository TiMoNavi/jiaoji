/**
 * 找人流水线（09 第 2 节）：意图理解 → 需求推理 → 多路召回 → 推理评估 → 校验 → 打分与曝光 → 呈现。
 * 模型和召回都从外部注入：本文件只做编排，便于用假模型做单元测试和评测。
 */
import { DEFAULT_EXPOSURE } from "./exposure";
import type { ExposureConfig, ExposureState } from "./exposure";
import { redactForModel, screenCard } from "./safety";
import { selectPicks } from "./score";
import type { SelectTrace } from "./score";
import { Intent } from "./types";
import type { Archetype, CardFact, Judgment, MatchCard, Pick } from "./types";
import { verifyJudgment } from "./verify";

export type Understood = { status: "ok"; intent: Intent } | { status: "clarify"; question: string };

export interface MatchModels {
  /** 收到的 query 已遮蔽联系方式 */
  understand(query: string): Promise<Understood>;
  /** 带上提问人自己的资料，才知道“和你互补”“和你相似”该对照什么；返回的第一个角度是直接满足需求的人 */
  reason(intent: Intent, asker?: MatchCard): Promise<Archetype[]>;
  /** 按一个角度的判断标准评估一批候选人。batch 里的 alias 是临时编号；返回的 Judgment.candidate 必须是 alias */
  evaluate(
    intent: Intent,
    angle: Archetype,
    batch: readonly { alias: string; card: MatchCard }[],
    asker?: MatchCard,
  ): Promise<Judgment[]>;
}

export interface Recall {
  /** 只看对方的“能给”和“证据”；不返回提问人自己（09 第 2.3 节） */
  candidates(
    intent: Intent,
    archetypes: readonly Archetype[],
    context: { askerId: string; exclude: ReadonlySet<string> },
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

export interface FindInput {
  askerId: string;
  /** 提问人自己的匹配卡（本人可见的事实）；有它才能判断“可能想认识”和“互补” */
  asker?: MatchCard;
  query: string;
  models: MatchModels;
  recall: Recall;
  ledger: ExposureLedger;
  now: number;
  /** 这条事实对提问人是否可见并允许引用 */
  isCitable?: (fact: CardFact, card: MatchCard) => boolean;
  config?: ExposureConfig;
  maxCandidates?: number;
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

async function recallCandidates(input: FindInput, intent: Intent, archetypes: Archetype[]) {
  const exclude = new Set([...intent.exclude, input.askerId]);
  const recalled = (
    await input.recall.candidates(intent, archetypes, { askerId: input.askerId, exclude })
  )
    .filter(({ card }) => !exclude.has(card.userId))
    .slice(0, input.maxCandidates ?? 50);
  // 带指令的事实先剔除；剔除后没有“能给”或“证据”的人不进评估
  const flagged: string[] = [];
  const screened = recalled.flatMap((item) => {
    const result =
      input.screenInstructions === false ? { card: item.card, flagged: [] } : screenCard(item.card);
    if (result.flagged.length > 0) flagged.push(item.card.userId);
    const useful = result.card.facts.some((f) => f.role === "offer" || f.role === "evidence");
    return useful ? [{ ...item, card: result.card }] : [];
  });
  return { screened, flagged };
}
type Candidates = Awaited<ReturnType<typeof recallCandidates>>["screened"];
async function evaluate(
  input: FindInput,
  intent: Intent,
  archetypes: Archetype[],
  screened: Candidates,
  batchSize: number,
) {
  const items = screened.map((item, i) => ({ ...item, alias: `c${i + 1}` }));
  const asker = input.asker ? screenCard(input.asker).card : undefined;
  const byAlias = new Map(items.map((item) => [item.alias, item]));
  const primary = archetypes[0]!;
  const angleOf = (item: { archetype?: string }) =>
    archetypes.find((a) => a.id === item.archetype) ?? primary;
  // 每个候选只对照自己所属角度的判断标准评估；同一角度的人分批
  const batches: { angle: Archetype; items: typeof items }[] = [];
  for (const angle of archetypes) {
    const mine = items.filter((item) => angleOf(item) === angle);
    for (let i = 0; i < mine.length; i += batchSize) {
      batches.push({ angle, items: mine.slice(i, i + batchSize) });
    }
  }
  const judged = await Promise.all(
    batches.map((batch) =>
      input.models.evaluate(
        intent,
        batch.angle,
        batch.items.map(({ alias, card }) => ({ alias, card })),
        asker,
      ),
    ),
  );
  return { items, asker, byAlias, angleOf, batches, judged };
}

function verify(input: FindInput, evaluation: Awaited<ReturnType<typeof evaluate>>) {
  const { byAlias, judged, asker, angleOf } = evaluation;
  const seen = new Set<string>();
  const verified = [];
  const claims = { total: 0, passed: 0 };
  for (const judgment of judged.flat()) {
    const item = byAlias.get(judgment.candidate);
    // 模型编造的编号、重复判断一律忽略
    if (!item || seen.has(item.alias)) continue;
    seen.add(item.alias);
    const angle = angleOf(item);
    const v = verifyJudgment({ ...judgment, candidate: item.card.userId }, item.card, {
      ...(asker ? { asker } : {}),
      criteria: angle.criteria,
      ...(input.isCitable
        ? { isCitable: (fact: CardFact) => input.isCitable!(fact, item.card) }
        : {}),
    });
    v.archetype = angle.id;
    claims.total += v.claims.total;
    claims.passed += v.claims.passed;
    verified.push(v);
  }
  return { verified, claims, seen };
}
async function select(
  input: FindInput,
  config: ExposureConfig,
  archetypes: Archetype[],
  verified: ReturnType<typeof verify>["verified"],
) {
  await input.ledger.load?.(verified.map((v) => v.candidate));
  const selected = selectPicks(verified, {
    angles: archetypes,
    state: input.ledger,
    ...(input.random ? { random: input.random } : {}),
    config,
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

export async function find(input: FindInput): Promise<FindResult> {
  const config = input.config ?? DEFAULT_EXPOSURE;
  const batchSize = input.batchSize ?? 8;
  const progress = input.progress ?? (() => {});

  progress("intent");
  const understood = await input.models.understand(redactForModel(input.query));
  if (understood.status === "clarify") return understood;
  const intent = Intent.parse(understood.intent);

  progress("reason");
  const askerCard = input.asker ? screenCard(input.asker).card : undefined;
  const archetypes = withCriteria(intent, await input.models.reason(intent, askerCard));

  progress("recall");
  const { screened, flagged } = await recallCandidates(input, intent, archetypes);
  progress("evaluate");
  const evaluation = await evaluate(input, intent, archetypes, screened, batchSize);
  progress("verify");
  const { verified, claims, seen } = verify(input, evaluation);
  const { picks, solved, trace } = await select(input, config, archetypes, verified);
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
      judged: seen.size,
      batches: evaluation.batches.length,
      claims,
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
