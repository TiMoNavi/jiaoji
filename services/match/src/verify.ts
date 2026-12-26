/**
 * 引用校验（09 第 2.7 节）：服务端逐条复验模型引用的事实。
 * 事实存在、对提问人可见并允许引用；有声明（等级 > 0）却没有一条有效引用的，降为 0，不用模型补写。
 *
 * 校验只管“引用是真的”，不规定哪一类事实能证明哪一类判断：需求不同，能证明它的事实也不同
 * （找队友看奖项和成果，找玩伴看兴趣）。“依据有多可信”由模型另给一项实力可信度，代码再按它计分。
 */
import type {
  CardFact,
  Criterion,
  Dimension,
  Judgment,
  MatchCard,
  Verified,
  VerifiedDimension,
  VerifiedFit,
} from "./types";

export interface VerifyOptions {
  /** 这条事实对提问人是否可见并允许引用；默认认为匹配卡中的事实都可以 */
  isCitable?: (fact: CardFact) => boolean;
  /** 提问人自己的匹配卡；判断标准涉及“和你互补、和你相似”时，用它核对 askerFacts */
  asker?: MatchCard;
  /** 这个候选所属角度的判断标准；没有则不检查编号 */
  criteria?: readonly Criterion[];
}

/** 比较摘录时忽略空白、标点、符号和大小写：模型常把标点、Markdown 星号换掉，这不算编造 */
export const normalizeQuote = (text: string) => text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

function verifyQuote(
  dimension: Dimension,
  valid: string[],
  own: string[],
  byId: ReadonlyMap<string, CardFact>,
): [VerifiedDimension, boolean] {
  // 等级 2 以上要有逐字摘录，否则只能算 1：“有明确依据”必须拿得出原文（D44 的口径）
  const quote = dimension.quote.trim();
  const quoted =
    quote.length >= 4 &&
    valid.some((id) => normalizeQuote(byId.get(id)!.text).includes(normalizeQuote(quote)));
  if (dimension.level >= 2 && !quoted) {
    return [
      {
        level: 1,
        facts: valid,
        askerFacts: own,
        claim: dimension.claim,
        quote: "",
        downgraded: "没有逐字摘录，降为 1",
      },
      true,
    ];
  }
  return [
    {
      level: dimension.level,
      facts: valid,
      askerFacts: own,
      claim: dimension.claim,
      quote: quoted ? quote : "",
    },
    true,
  ];
}
function checkDimension(
  dimension: Dimension,
  byId: ReadonlyMap<string, CardFact>,
  askerById: ReadonlyMap<string, CardFact>,
  isCitable: (fact: CardFact) => boolean,
): [VerifiedDimension, boolean] {
  const valid = [...new Set(dimension.facts)].filter((id) => {
    const fact = byId.get(id);
    return fact !== undefined && isCitable(fact);
  });
  const own = [...new Set(dimension.askerFacts)].filter((id) => askerById.has(id));
  if (dimension.level === 0) {
    return [{ level: 0, facts: valid, askerFacts: own, claim: dimension.claim, quote: "" }, false];
  }
  if (valid.length === 0) {
    return [
      { level: 0, facts: [], askerFacts: [], claim: "", quote: "", downgraded: "没有有效依据" },
      true,
    ];
  }
  return verifyQuote(dimension, valid, own, byId);
}

export function verifyJudgment(
  judgment: Judgment,
  card: MatchCard,
  options: VerifyOptions = {},
): Verified {
  const isCitable = options.isCitable ?? (() => true);
  const byId = new Map(card.facts.map((fact) => [fact.id, fact]));
  const askerById = new Map((options.asker?.facts ?? []).map((fact) => [fact.id, fact]));
  const known = options.criteria ? new Set(options.criteria.map((c) => c.id)) : undefined;

  const checked: [VerifiedDimension, boolean][] = [];
  const fits: VerifiedFit[] = [];
  const seen = new Set<string>();
  for (const fit of judgment.fits) {
    // 编造的标准编号、重复的判断都忽略
    if ((known && !known.has(fit.criterion)) || seen.has(fit.criterion)) continue;
    seen.add(fit.criterion);
    const result = checkDimension(fit, byId, askerById, isCitable);
    checked.push(result);
    fits.push({ criterion: fit.criterion, ...result[0] });
  }
  const credibility = checkDimension(judgment.credibility, byId, askerById, isCitable);
  checked.push(credibility);

  const result: Verified = {
    candidate: judgment.candidate,
    reasoning: judgment.reasoning,
    fits,
    credibility: credibility[0],
    opener: judgment.opener,
    claims: {
      total: checked.filter(([, isClaim]) => isClaim).length,
      passed: checked.filter(([d, isClaim]) => isClaim && !d.downgraded).length,
    },
  };
  if (judgment.archetype) result.archetype = judgment.archetype;
  return result;
}
