/**
 * 引用校验（09 第 2.7 节）：服务端逐条复验模型引用的事实。
 * 事实存在、对提问人可见并允许引用；有声明（等级 > 0）却没有一条有效引用的，降为 0，不用模型补写。
 *
 * 校验只管“引用是真的”，不规定哪一类事实能证明哪一类判断：需求不同，能证明它的事实也不同
 * （找队友看奖项和成果，找玩伴看兴趣）。“依据有多可信”由模型另给一项实力可信度，代码再按它计分。
 */
import { omitCommercialIntent } from "./types";
import { looksLikeInstruction, redactForModel } from "./safety";
import type {
  Archetype,
  CardFact,
  Criterion,
  Dimension,
  Judgment,
  MatchCard,
  MatchContext,
  ModelAccess,
  Verified,
  VerifiedDimension,
  VerifiedFit,
} from "./types";

const ELIGIBLE_ROLES = new Set(["offer", "evidence", "interest", "style", "identity", "now"]);
const PROCUREMENT =
  /采购|求购|询价|招标|购买意向|下单|买入|购入|购置|采买|供应商|(?:想|要|准备|计划|打算|考虑|希望|拟)买|purchase intent|procurement/iu;

/** 按本场约定过滤采购线索。外部文本在拼提示词前遮住联系方式，数据和标记分开。 */
export function modelText(text: string, context?: MatchContext): string {
  if (omitCommercialIntent(context) && PROCUREMENT.test(text)) return "";
  return redactForModel(text);
}

export function escapedText(text: string, context?: MatchContext): string {
  return modelText(text, context)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const SKILL_REQUEST =
  /教练|老师|指导|求教|教学|教我|培训|带我入门|借用|器材|代练|带练|教人|陪练|授课/u;

export function wantsCompanion(intent: { goal: string; helpKind: string }) {
  const request = `${intent.goal} ${intent.helpKind}`;
  return (
    /同好|玩伴|搭子|一起玩|一起练|球友|跑友|摄影伙伴|共同兴趣/u.test(request) &&
    !SKILL_REQUEST.test(request)
  );
}

/** 仅处理上游已授权的事实。拒绝需要、联系方式和带指令的内容，不能靠角色补授权。 */
export function modelFact(fact: CardFact, context?: MatchContext): CardFact | undefined {
  const { id, role, block } = fact;
  if (!ELIGIBLE_ROLES.has(role) || !/^[\p{L}\d_-]+$/u.test(block)) return undefined;
  if (/contact|seeking|^needs?$|^links$|联系方式|我需要/iu.test(block)) return undefined;
  if (
    modelText(block, context) !== block ||
    looksLikeInstruction(block) ||
    looksLikeInstruction(fact.text)
  )
    return undefined;
  const text = modelText(fact.text, context).trim();
  if (!text || !text.replace(/\[(?:手机号|身份证号|邮箱|微信号)\]/gu, "").trim()) return undefined;
  return { id, role, block, text };
}

export function allowedCard(
  card: MatchCard | undefined,
  access: ModelAccess,
  intent?: { goal: string; helpKind: string },
  question = "",
) {
  if (
    !card ||
    (access.context && (!access.context.eventId || card.eventId !== access.context.eventId))
  )
    return undefined;
  const allowInterest = !SKILL_REQUEST.test(question) && (!intent || wantsCompanion(intent));
  const facts: CardFact[] = [];
  for (const fact of card.facts) {
    if (fact.role === "interest" && !allowInterest) continue;
    if (access.isCitable && !access.isCitable(fact, card)) continue;
    const allowed = modelFact(fact, access.context);
    if (allowed) facts.push(allowed);
  }
  return facts.length ? { userId: card.userId, eventId: card.eventId, facts } : undefined;
}

const SHARED_HOBBY =
  /(?:共同|相同|相似|相近|一样)的?(?:兴趣|爱好)|(?:兴趣|爱好)(?:一致|相同|相似|相近|重合)|同好/u;

export function suggestsAbility(text: string) {
  return (
    SKILL_REQUEST.test(text) ||
    /教|能力|擅长|借用|提供|解难|实操|指导|能帮|互补|导师|带你入门|负责|做过|解决|排查|经验|(?:能否|愿意|可以|能够|能)(?:出资|投资)/u.test(
      text,
    )
  );
}

/** 只有整个角度单独核对共同爱好时才使用双方兴趣，不能用兴趣支撑其他判断。 */
export function sharedInterestAngle(angle?: Archetype) {
  if (!angle?.criteria.length) return false;
  const subjects = angle.criteria.map((criterion) => criterion.text);
  const text = [angle.label, angle.description, ...subjects].join(" ");
  if (suggestsAbility(text)) return false;
  return subjects.every((subject) => SHARED_HOBBY.test(subject));
}

export const interestFocus = { goal: "两人有何共同兴趣", helpKind: "同好" };

export function interestsOnly(card: MatchCard | undefined, access: ModelAccess) {
  const allowed = allowedCard(card, access, interestFocus);
  const facts = allowed?.facts.filter((fact) => fact.role === "interest");
  return allowed && facts?.length ? { ...allowed, facts } : undefined;
}

export function citedBothSides(verified: Verified) {
  const cited = verified.fits.filter((fit) => fit.level > 0);
  return (
    cited.length > 0 &&
    cited.every((fit) => fit.level >= 2 && fit.quote && fit.facts.length && fit.askerFacts.length)
  );
}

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
    normalizeQuote(quote).length >= 2 &&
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

/** 每次调用单独编号，避免向模型披露项目或事实的持久编号。只接受本次、本人对应的临时引用。 */
export class PromptFacts {
  private readonly refs = new Map<string, { owner: string; id: string }>();

  encode(owner: string, facts: readonly CardFact[]) {
    return facts.map((fact) => {
      const id = `r${this.refs.size + 1}`;
      this.refs.set(id, { owner, id: fact.id });
      return { ...fact, id };
    });
  }

  original(owner: string, id: string) {
    const ref = this.refs.get(id);
    return ref?.owner === owner ? ref.id : undefined;
  }

  private resolve(owner: string, ids: string[]) {
    return ids.flatMap((id) => this.original(owner, id) ?? []);
  }

  judgment(item: Judgment) {
    const restore = <T extends Dimension>(dimension: T) => ({
      ...dimension,
      facts: this.resolve(item.candidate, dimension.facts),
      askerFacts: this.resolve("asker", dimension.askerFacts),
    });
    return {
      ...item,
      fits: item.fits.map(restore),
      credibility: restore(item.credibility),
    };
  }

  presentation(raw: Record<string, unknown>) {
    if (!Array.isArray(raw.evidence)) return raw;
    const evidence = raw.evidence.map((item: Record<string, unknown>) => ({
      fact: this.original("ta", String(item?.fact ?? item?.factId ?? "")),
      quote: item?.quote,
    }));
    return { ...raw, evidence };
  }
}
