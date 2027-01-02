/**
 * 打分与选人（09 第 2.5 节，D43、D48）：模型只给判断，排名由代码计算。
 *
 * 判断标准不是写死的：每个角度带着模型按这次需求写出的几条标准（must / important / nice）。
 * 代码只做通用的事：
 * - 满足程度 `fitOf`：必须项都有明确依据 → direct；必须项都至少沾边、且至少一半有明确依据 → partial；否则 weak；
 *   只有“沾边、自述”的人不够格，宁可少给，不拿一排“△”凑数；
 * - 分数 `baseScore`：各条标准按重要性加权，再加上实力可信度（只有自述的实力分低）；
 * - 选人：每个角度各取最好的，再按角度顺序轮流补满（第一个角度先补），最多 4 人；同一个人只出现一次；曝光限流不变；
 * - 没有人达到 partial 以上时，给最接近的两位，并如实标记 solved = false。
 */
import { DEFAULT_EXPOSURE, decideExposure } from "./exposure";
import type { BlockReason, ExposureConfig, ExposureState } from "./exposure";
import { CREDIBILITY_SHARE, IMPORTANCE_WEIGHT, matchContextKey, phaseFocus } from "./types";
import { normalizeQuote } from "./verify";
import { tokenize } from "./recall";
import type {
  Archetype,
  CardFact,
  Criterion,
  FitLevel,
  Intent,
  MatchCard,
  MatchContext,
  Pick,
  Verified,
} from "./types";

const levelOf = (v: Verified, criterionId: string) =>
  v.fits.find((fit) => fit.criterion === criterionId)?.level ?? 0;

/** 判断“有没有直接满足”所看的标准：必须项；没有必须项就看重要项；都没有则不设门槛 */
function gating(criteria: readonly Criterion[]) {
  const must = criteria.filter((c) => c.importance === "must");
  if (must.length > 0) return must;
  return criteria.filter((c) => c.importance === "important");
}

export function fitOf(v: Verified, criteria: readonly Criterion[]): FitLevel {
  const levels = gating(criteria).map((c) => levelOf(v, c.id));
  if (levels.length === 0) return "partial";
  if (levels.every((level) => level >= 2)) return "direct";
  const clear = levels.filter((level) => level >= 2).length;
  if (levels.every((level) => level >= 1) && clear * 2 >= levels.length) return "partial";
  return "weak";
}

/** 0–1：各条标准按重要性加权的满足程度，再按 CREDIBILITY_SHARE 混入实力可信度 */
export function baseScore(v: Verified, criteria: readonly Criterion[]): number {
  const total = criteria.reduce((sum, c) => sum + IMPORTANCE_WEIGHT[c.importance], 0);
  const coverage =
    total === 0
      ? 0
      : criteria.reduce((sum, c) => sum + IMPORTANCE_WEIGHT[c.importance] * levelOf(v, c.id), 0) /
        (3 * total);
  return (1 - CREDIBILITY_SHARE) * coverage + (CREDIBILITY_SHARE * v.credibility.level) / 3;
}

type RequestPreference = { mode: "specific" } | { mode: "topic"; terms: ReadonlySet<string> };

/** 只在原话确实是围绕活动主题的开放邀请时启用。模型的分类不能盖过具体限定。 */
export function requestPreference(
  context: MatchContext | undefined,
  query: string,
  intent: Intent,
): RequestPreference | undefined {
  if (!context || !phaseFocus(context)) return;
  const specific = { mode: "specific" } as const;
  if (intent.constraints.length || intent.requestScope === "specific") return specific;
  if (intent.requestScope !== "topic") return;
  const subject = query
    .trim()
    .replace(
      /^(?:我(?:们)?)?(?:想要?|希望|打算|能否|可以)?(?:认识|结识|找|聊聊|交流)(?:几位|一位|一些|几个|一个)?(?:做|从事|关注|参与)?/u,
      "",
    )
    .replace(/[。？！?!]+$/u, "")
    .replace(/(?:的(?:人|朋友|同行|伙伴|同伴))$/u, "")
    .trim();
  const inEvent = [context.title, context.description].some((line) => line.includes(subject));
  if (!inEvent || subject.length < 2) return specific;
  return { mode: "topic", terms: new Set(tokenize(subject)) };
}

function invitesCollaboration(source: string, quote: string) {
  // 截取的原文可能刚好省去否定词、第三人称或过去时，要连同整条事实检查。
  if (
    /不希望|不接受|不方便|未考虑|暂缓|已满员|不准备|介绍|招募|代发|代问|曾经|当时|过去|以前|去年|上届/u.test(
      source,
    )
  )
    return false;
  if (
    /(?:同事|同学|朋友|他人|别人|队友|对方|他们|她们|他|她)(?:也|还|都)?(?:愿|想|希望|打算|可以|期待|有意)/u.test(
      source,
    )
  )
    return false;
  return /(?:愿意|乐意|有意|我愿|我想|可以|希望|期待|打算)[^。？！；]{0,22}(?:组队|加入|分工|协作|搭档|合作开发|一起完成)/u.test(
    quote,
  );
}

/** 时段只调整已经过门槛的证据排序。不能靠模型的判断文案或同卡里没被引用的其他事实加分。 */
function phaseEvidence(focus: ReturnType<typeof phaseFocus>, fact: CardFact, quote: string) {
  if (!normalizeQuote(fact.text).includes(normalizeQuote(quote))) return false;
  if (/不会|不能|不愿|不想|没做|没有|并非|暂不|拒绝|不考虑|不再|无意|不打算|谢绝/u.test(fact.text))
    return false;
  if (focus === "recruiting")
    return fact.role === "offer" && invitesCollaboration(fact.text, quote);
  if (fact.role !== "evidence") return false;
  if (focus === "workshop") return /调试|定位.*问题|排查|诊断|修复|解决|优化|排障/u.test(quote);
  if (focus === "showcase")
    return (
      fact.block === "本场项目" ||
      /(?:本场|本次).*(?:作品|项目).*(?:作者|负责|开发|演示|提交)/u.test(quote)
    );
  return false;
}

function citedFocus(v: Verified, options: SelectOptions, required?: readonly Criterion[]) {
  const focus = phaseFocus(options.context);
  const card = options.sources?.get(v) ?? options.cards?.get(v.candidate);
  if (!focus || !card || card.eventId !== options.context?.eventId) return false;
  const terms = options.preference?.mode === "topic" ? options.preference.terms : undefined;
  return v.fits.some(
    (fit) =>
      fit.level >= 2 &&
      fit.quote &&
      (!required || required.some((item) => item.id === fit.criterion)) &&
      (!terms || tokenize(fit.quote).some((term) => terms.has(term))) &&
      card.facts.some(
        (fact) => fit.facts.includes(fact.id) && phaseEvidence(focus, fact, fit.quote),
      ),
  );
}

function contextualScore(v: Verified, criteria: readonly Criterion[], options: SelectOptions) {
  const score = baseScore(v, criteria);
  if (options.preference || !phaseFocus(options.context)) return score;
  const card = options.sources?.get(v) ?? options.cards?.get(v.candidate);
  if (!card || card.eventId !== options.context?.eventId) return score;
  return score * 0.9 + (citedFocus(v, options) ? 0.1 : 0);
}

export interface SelectOptions {
  context?: MatchContext;
  preference?: RequestPreference;
  cards?: ReadonlyMap<string, MatchCard>;
  /** 同一人从多个角度入选时，每次判断只能使用对应角度核对过的资料。 */
  sources?: ReadonlyMap<Verified, MatchCard>;
  angles: readonly Archetype[];
  state: ExposureState;
  config?: ExposureConfig;
  /** 最多返回几人，默认取 config.perQuery */
  limit?: number;
  /** 同分时的随机打散；不给则按编号排，结果可复现。线上应传 Math.random，避免同分的人总是编号小的先出现 */
  random?: () => number;
}

export interface SelectTrace {
  userId: string;
  stage: "gate" | "blocked" | "ranked";
  reason?: BlockReason | "below_gate";
  angle?: string;
}

export interface SelectResult {
  picks: Pick[];
  /** 有没有人直接满足第一个角度（直接满足需求的人）的必须项；false 时界面要如实说“没有人完全对上，这是最接近的” */
  solved: boolean;
  /** 仅供 match_runs 记录；绝不给提问人看（09 第 2.6 节“不透露”） */
  trace: SelectTrace[];
}

interface Scored {
  v: Verified;
  angle: Archetype;
  fit: FitLevel;
  score: number;
  tie: number;
}

/** 只在首角度已直接满足需求、且各条标准的加权满足度达到本批最佳时比较时段。
 * 优势上限是履历可信度这一项的权重，不改任何标准的证据等级。 */
function preferTopic(list: Scored[], options: SelectOptions) {
  if (options.preference?.mode !== "topic") return;
  const proof = ({ angle, v }: Scored) =>
    angle.criteria.reduce(
      (sum, criterion) => sum + IMPORTANCE_WEIGHT[criterion.importance] * levelOf(v, criterion.id),
      0,
    );
  const best = Math.max(...list.map(proof));
  for (const item of list) {
    const fits =
      item.fit === "direct" &&
      proof(item) === best &&
      citedFocus(item.v, options, gating(item.angle.criteria));
    item.score = (item.score + (fits ? CREDIBILITY_SHARE : 0)) / (1 + CREDIBILITY_SHARE);
  }
}

function sortCandidates(qualified: Map<string, Scored[]>, closest: Scored[]) {
  const order = (a: Scored, b: Scored) =>
    b.score - a.score || a.tie - b.tie || (a.v.candidate < b.v.candidate ? -1 : 1);
  for (const list of qualified.values()) list.sort(order);
  closest.sort(order);
}
function rankCandidates(
  verified: readonly Verified[],
  options: SelectOptions,
  config: ExposureConfig,
  trace: SelectTrace[],
  angles: SelectOptions["angles"],
  primary: Archetype | undefined,
) {
  const angleOf = (v: Verified) => angles.find((a) => a.id === v.archetype) ?? primary;

  const qualified = new Map<string, Scored[]>(angles.map((a) => [a.id, []]));
  const closest: Scored[] = [];
  for (const v of verified) {
    const angle = angleOf(v);
    if (!angle) continue;
    const blocked = decideExposure(v.candidate, options.state, config);
    if (blocked) {
      trace.push({ userId: v.candidate, stage: "blocked", reason: blocked });
      continue;
    }
    const scored: Scored = {
      v,
      angle,
      fit: fitOf(v, angle.criteria),
      score: contextualScore(v, angle.criteria, options),
      tie: options.random?.() ?? 0,
    };
    if (scored.fit === "weak") {
      trace.push({ userId: v.candidate, stage: "gate", reason: "below_gate" });
      closest.push(scored);
    } else {
      qualified.get(angle.id)!.push(scored);
    }
  }
  if (primary) preferTopic(qualified.get(primary.id)!, options);
  sortCandidates(qualified, closest);
  return { qualified, closest };
}
function createPicker(chosen: Pick[], trace: SelectTrace[], contextKey?: string) {
  const taken = new Set<string>();
  /** 列表已按分数排好序：取第一个还没被选过的人 */
  const take = (list: Scored[]) => {
    const best = list.find((item) => !taken.has(item.v.candidate));
    if (!best) return false;
    taken.add(best.v.candidate);
    chosen.push({
      ...(contextKey ? { contextKey } : {}),
      userId: best.v.candidate,
      angle: best.angle.id,
      fit: best.fit,
      score: best.score,
      verified: best.v,
    });
    trace.push({ userId: best.v.candidate, stage: "ranked", angle: best.angle.id });
    return true;
  };
  return take;
}

/** 每次名单缩减后，只有仍在名单里的主要需求直接匹配者才算满足。 */
export function matchesPrimary(picks: readonly Pick[], angles: readonly Archetype[]) {
  const primary = angles[0];
  return !!primary && picks.some((pick) => pick.fit === "direct" && pick.angle === primary.id);
}

export function selectPicks(verified: readonly Verified[], options: SelectOptions): SelectResult {
  const config = options.config ?? DEFAULT_EXPOSURE;
  const trace: SelectTrace[] = [];
  const limit = options.limit ?? config.perQuery;
  const angles = options.angles;
  const primary = angles[0];
  const { qualified, closest } = rankCandidates(verified, options, config, trace, angles, primary);
  const chosen: Pick[] = [];
  const take = createPicker(chosen, trace, matchContextKey(options.context));
  // 按角度顺序轮流取：先每个角度各取最好的一个，名额有剩再从第一个角度开始补，呈现的角度不单一
  for (let progressed = true; progressed && chosen.length < limit;) {
    progressed = false;
    for (const angle of angles) {
      if (chosen.length < limit && take(qualified.get(angle.id)!)) progressed = true;
    }
  }
  // 没有人达到沾边以上：给最接近的两位，并如实标记
  if (chosen.length === 0) {
    for (let i = 0; i < Math.min(2, limit); i += 1) if (!take(closest)) break;
  }

  const solved = matchesPrimary(chosen, angles);
  return { picks: chosen, solved, trace };
}
