/**
 * 呈现（09 第 2.7 节）：把一次推荐写成提问人看得懂的话。
 *
 * 模型只负责措辞，**内容必须有依据**：
 * - 每条摘录必须逐字出现在这个人被允许引用的事实里（服务端复验，不通过就丢弃该条）；
 * - 没有任何有效摘录，整张卡退回模板文案，不让模型自由发挥；
 * - 不出现分数、维度名、内部编号等黑话；
 * - 如实说明不确定之处（例如只写了“会”、没有做过的证据）；
 * - 对口程度（fit）和实力可信度的提醒由代码按判断结果给出，不听模型自己说；
 * - 模型文案没过校验，也不让这个人消失：退回由原文摘录和对照结果拼成的模板，仍然有内容。
 */
import { matchContextKey } from "./types";
import type { Archetype, CardFact, FitLevel, MatchCard, ModelAccess, Pick } from "./types";
import {
  allowedCard,
  citedBothSides,
  interestFocus,
  interestsOnly,
  modelText,
  normalizeQuote,
  sharedInterestAngle,
  suggestsAbility,
} from "./verify";

export interface Presentation {
  /** 一句话：为什么推荐 TA，站在提问人的角度，用“你” */
  headline: string;
  /** 依据：逐字摘自 TA 自己写的资料 */
  evidence: { factId: string; quote: string }[];
  /** 一句话的提醒：先说长处，再说一处不确定，不写成免责声明；没有就空 */
  caveat: string;
  /** 可以怎么开口 */
  opener: string;
  /** 对口程度，由代码按判断标准算出：direct 必须项都有明确依据；partial 都至少沾边；weak 有必须项没有依据 */
  fit: FitLevel;
  /** 文案来源：模型措辞通过校验，还是退回模板 */
  source: "model" | "template";
}

export interface PresentInput extends ModelAccess {
  /** 提问人原话（已遮蔽联系方式） */
  query: string;
  intent: { goal: string; helpKind: string };
  pick: Pick;
  /** 这个人所属的角度：文案要说清是哪一类人、对照哪几条标准 */
  angle?: Archetype;
  card: MatchCard;
  /** 提问人自己的卡；判断标准涉及“和你互补、和你相似”时，文案要同时说到提问人的哪一点 */
  asker?: MatchCard;
  /** 上一版文案里被核对出没有依据的说法，重写时必须去掉 */
  feedback?: readonly string[];
}

export interface Presenter {
  write(input: PresentInput): Promise<unknown>;
  /**
   * 逐句核对：文案里关于 TA 的事实性说法（做过、会、学过什么）是否都能在 TA 的资料里找到依据。
   * 返回没有依据的说法；没有问题返回空数组。摘录校验只能保证引用是真的，管不住标题说得比摘录更多。
   */
  check?(input: PresentInput, draft: Presentation, facts: readonly CardFact[]): Promise<string[]>;
}

const norm = normalizeQuote;

/** 这一条推荐里，推荐理由实际引用过的事实（先看满足程度高的标准，再看实力依据，去重） */
export function citedFacts(pick: Pick, card: MatchCard): CardFact[] {
  const v = pick.verified;
  const order = [...v.fits.toSorted((a, b) => b.level - a.level), v.credibility];
  const byId = new Map(card.facts.map((fact) => [fact.id, fact]));
  const ids = [...new Set(order.flatMap((d) => (d.level > 0 ? d.facts : [])))];
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

/** 推荐理由引用的提问人自己的事实 */
export function citedAskerFacts(pick: Pick, asker?: MatchCard): CardFact[] {
  if (!asker) return [];
  const ids = new Set(pick.verified.fits.flatMap((fit) => fit.askerFacts));
  return asker.facts.filter((fact) => ids.has(fact.id));
}

/** 实力可信度不高时，一句很短的提醒：自述的数字、技能标签、项目介绍不是另外可核对的证据 */
export function credibilityNote(pick: Pick): string {
  return pick.verified.credibility.level >= 2 ? "" : "注意：实力目前只是 TA 的自述。";
}

/**
 * 对照结果：每条判断标准的满足程度，并附上这一条所依据的原文（摘自 TA 的资料，截短）。
 * 界面逐条展示“✓ 条件 —「原文」”，读的人自己就能看出依据是实打实的成果，还是只列了个项目名。
 */
export function coverage(pick: Pick, angle: Archetype) {
  return angle.criteria.map((criterion) => {
    const fit = pick.verified.fits.find((x) => x.criterion === criterion.id);
    return {
      text: criterion.text,
      importance: criterion.importance,
      level: fit?.level ?? 0,
      // 只展示逐字摘录；等级 1 没有摘录，不拿不相干的开头充数
      ...(fit?.quote ? { quote: clip(fit.quote) } : {}),
    };
  });
}

const JARGON = /(solve|evidence|motive|affinity|complement|level|得分|评分|维度|分数)/u;

/** 校验模型写的文案；返回通过校验的版本，或 undefined（调用方退回模板） */
export function verifyPresentation(
  raw: unknown,
  allowed: readonly CardFact[],
): Presentation | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const headline = typeof r.headline === "string" ? r.headline.trim() : "";
  if (!headline || JARGON.test(headline)) return undefined;
  const byId = new Map(allowed.map((fact) => [fact.id, fact]));
  const evidence: Presentation["evidence"] = [];
  for (const item of Array.isArray(r.evidence) ? r.evidence : []) {
    const e = item as Record<string, unknown>;
    const fact = byId.get(String(e.fact ?? e.factId ?? ""));
    const quote = typeof e.quote === "string" ? e.quote.trim() : "";
    if (!fact || quote.length < 4 || norm(quote).length < 2) continue;
    if (!norm(fact.text).includes(norm(quote))) continue;
    evidence.push({ factId: fact.id, quote });
  }
  if (evidence.length === 0) return undefined;
  // 依据宁少勿滥：最多两条
  evidence.splice(2);
  const text = (key: string) => (typeof r[key] === "string" ? (r[key] as string).trim() : "");
  const caveat = text("caveat");
  const opener = text("opener");
  if (JARGON.test(caveat) || JARGON.test(opener)) return undefined;
  const end = (t: string) => (t && !/[。！？.!?…）)」”]$/u.test(t) ? `${t}。` : t);
  // fit 先给默认值，由 present() 改成代码算出的结果
  return {
    headline: end(headline),
    evidence,
    caveat: end(caveat),
    opener,
    fit: "partial",
    source: "model",
  };
}

const CLIP = 60;
const clip = (text: string) => {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > CLIP ? `${flat.slice(0, CLIP)}…` : flat;
};

/** 模板文案：没有模型也能给出诚实、有依据的说明——TA 自己写的一段原文，加一句最要紧的提醒 */
export function templatePresentation(pick: Pick, card: MatchCard, angle?: Archetype): Presentation {
  const facts = citedFacts(pick, card);
  const lead =
    facts.length > 0
      ? facts
      : card.facts.filter((f) => f.role === "offer" || f.role === "evidence");
  const gaps = angle
    ? coverage(pick, angle)
        .filter((c) => c.level < 2 && c.importance !== "nice")
        .slice(0, 1)
        .map((c) => c.text)
    : [];
  const caveat = [
    gaps.length > 0 ? `资料没直接写到「${gaps[0]}」，聊了才知道。` : "",
    credibilityNote(pick),
  ]
    .filter(Boolean)
    .join("");
  return {
    headline: lead[0]
      ? `TA 写到：「${clip(lead[0].text)}」`
      : "TA 的资料里没有和你的需求直接相关的内容。",
    evidence: lead.slice(0, 2).map((f) => ({ factId: f.id, quote: clip(f.text) })),
    caveat,
    opener: "",
    fit: pick.fit,
    source: "template",
  };
}

/** 开头那句话：鼓励交流，如实但不防御——没有人完全写到时，说“比较接近、值得先聊聊”，不说“没有人满足” */
export function summaryLine(
  items: readonly { fit: FitLevel }[],
  solved = items.some((item) => item.fit === "direct"),
): string {
  if (items.length === 0)
    return "这场里暂时没有资料能对上你说的这件事，换个说法或者放宽一点条件试试？";
  if (solved) return `我给你挑了 ${items.length} 位值得聊一聊的人：`;
  return `没有人把你要的几点都明确写出来，不过下面 ${items.length} 位和你要的比较接近，值得先聊聊看：`;
}

class StaleEvidence extends Error {}

/** 复核发生在每个模型请求和最终输出前。中途撤权时不能再发送草稿或回退到旧卡。 */
export function currentPresentation(input: PresentInput) {
  const { pick, context } = input;
  if (pick.contextKey !== matchContextKey(context))
    throw new StaleEvidence("活动或时段已变化，请重新找人");
  const shared =
    input.angle?.id === pick.angle &&
    sharedInterestAngle(input.angle) &&
    citedBothSides(pick.verified);
  const currentCard = (source?: MatchCard) =>
    shared ? interestsOnly(source, input) : allowedCard(source, input, input.intent, input.query);
  const card = shared ? interestsOnly(input.card, input) : allowedCard(input.card, input);
  const asker = currentCard(input.asker);
  if (!card || card.userId !== pick.userId) throw new StaleEvidence("候选人的引用权限已失效");
  const allowed = citedFacts(pick, card);
  if (context || input.isCitable || shared) ensureEvidence(pick, allowed, asker);
  const focus = shared ? { query: interestFocus.goal, intent: interestFocus } : {};
  return { input: { ...input, ...focus, card, asker }, allowed };
}

function ensureEvidence(pick: Pick, allowed: readonly CardFact[], asker?: MatchCard) {
  const facts = new Map(allowed.map((fact) => [fact.id, norm(fact.text)]));
  const own = new Set(asker?.facts.map((fact) => fact.id));
  const claims = [...pick.verified.fits, pick.verified.credibility].filter((fit) => fit.level > 0);
  const invalid = claims.some(
    (claim) =>
      !claim.facts.length ||
      claim.facts.some((id) => !facts.has(id)) ||
      claim.askerFacts.some((id) => !own.has(id)) ||
      (claim.level >= 2 &&
        (!norm(claim.quote) ||
          !claim.facts.some((id) => facts.get(id)?.includes(norm(claim.quote))))),
  );
  if (!allowed.length || !claims.length || invalid)
    throw new StaleEvidence("原有引用依据已失效，请重新找人");
}

function safeDraft(draft: Presentation, input: PresentInput) {
  const texts = [
    draft.headline,
    draft.caveat,
    draft.opener,
    ...draft.evidence.map((row) => row.quote),
  ];
  const facts = citedFacts(input.pick, input.card);
  const personal = facts.every((f) => f.role !== "offer" && f.role !== "evidence");
  if ((personal || sharedInterestAngle(input.angle)) && texts.some(suggestsAbility)) return false;
  return texts.every((text) => modelText(text, input.context) === text);
}

export async function present(presenter: Presenter, input: PresentInput): Promise<Presentation> {
  const note = credibilityNote(input.pick);
  let feedback: readonly string[] = input.feedback ?? [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = currentPresentation(input);
    try {
      const raw = await presenter.write({ ...current.input, feedback });
      const next = currentPresentation(input);
      const draft = verifyPresentation(raw, next.allowed);
      if (!draft || !safeDraft(draft, input)) continue;
      const unsupported = (await presenter.check?.(next.input, draft, next.allowed)) ?? [];
      if (unsupported.length === 0) {
        currentPresentation(input);
        const caveat = draft.caveat.includes("自述") ? draft.caveat : `${draft.caveat}${note}`;
        return { ...draft, fit: input.pick.fit, caveat };
      }
      feedback = unsupported;
    } catch (error) {
      if (error instanceof StaleEvidence) throw error;
      /* 只重试模型失败，不能让失效证据进入下一轮。 */
    }
  }
  const current = currentPresentation(input);
  return templatePresentation(input.pick, current.input.card, input.angle);
}
