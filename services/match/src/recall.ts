/**
 * 按全文、概念和兴趣提供排序线索，保留所有通过授权的候选。
 *
 * 这里是**内存版的参考实现**：全文（BM25）、概念匹配、融合三部分，规则和生产里的 Postgres
 * 实现保持一致（M1 用 pg 全文检索、概念表和 pgvector 实现同样的接口）。向量通道还没有，
 * 因为 DeepSeek 没有向量接口、自托管的中文向量模型未定（见 41 STATUS）；融合方式对通道数量没有要求，
 * 补上之后只是多一路排名。
 *
 * 找能力只看对方的“能给”和“证据”，另按身份、现状和同好排顺序。始终不看对方的“想找”。
 * 精排由模型评估和代码打分完成。
 */
import type { Archetype, Intent, MatchCard } from "./types";
import type { Recall } from "./pipeline";
import { allowedCard, wantsCompanion } from "./verify";

/** 汉字取相邻二元组（单个汉字的“词”是虚词、噪声，丢掉）；字母数字取整个词（Rust、STM32、ROS2 这类词不能被切碎） */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const run of text.toLowerCase().matchAll(/[a-z0-9][a-z0-9+#.]*|[一-鿿]+/gu)) {
    const piece = run[0];
    if (/^[a-z0-9]/u.test(piece)) {
      const word = piece.replace(/\.+$/u, "");
      if (word.length >= 2) out.push(word);
    } else if (piece.length > 1) {
      for (let i = 0; i + 1 < piece.length; i += 1) out.push(piece.slice(i, i + 2));
    }
  }
  return out;
}

interface Doc {
  id: string;
  length: number;
  tf: Map<string, number>;
  concepts: string[][];
  interest: Set<string>;
  identity: Set<string>;
}

const ROLES = new Set(["offer", "evidence"]);

/** 同义词只参与本地找人，不改写用作依据的原文。电影里的 MCU 不扩展到硬件。 */
function withSynonyms(text: string, background: string) {
  const film = /电影|影视|漫威|marvel|cinematic universe/iu.test(text + " " + background);
  const synonym = film ? "漫威宇宙" : "单片机";
  return text.replace(/\bmcu\b/giu, ` ${synonym} `);
}

function conceptTokens(text: string, background = "") {
  return tokenize(withSynonyms(text, background));
}

function cardTerms(card: MatchCard, concepts: readonly string[]) {
  const evidence = card.facts.filter((fact) => ROLES.has(fact.role)).map((fact) => fact.text);
  const tokens = evidence.flatMap((text) => conceptTokens(text));
  const background = evidence.join(" ");
  const own = concepts
    .map((concept) => conceptTokens(concept, background))
    .filter((terms) => terms.length);
  const interest = card.facts
    .filter((fact) => fact.role === "interest")
    .flatMap((fact) => tokenize(fact.text));
  const identity = card.facts
    .filter((fact) => fact.role === "identity" || fact.role === "now")
    .flatMap((fact) => tokenize(fact.text));
  return { tokens, own, interest: new Set(interest), identity: new Set(identity) };
}

export class RecallIndex {
  private readonly docs: Doc[];
  private readonly df = new Map<string, number>();
  private readonly avgLength: number;
  /** 概念词（分词后）出现在多少人的概念表里，用于加权 */
  private readonly conceptDf = new Map<string, number>();

  constructor(
    cards: readonly MatchCard[],
    /** 用户编号 → 该人“能做的事”的概念词，由模型在画像发布时提取（09 第 3.3 节）；可缺省 */
    concepts: ReadonlyMap<string, readonly string[]> = new Map(),
  ) {
    this.docs = cards.map((card) => {
      const { tokens, own, interest, identity } = cardTerms(card, concepts.get(card.userId) ?? []);
      const tf = new Map<string, number>();
      for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
      for (const token of tf.keys()) this.df.set(token, (this.df.get(token) ?? 0) + 1);
      const seen = new Set(own.flat());
      for (const token of seen) this.conceptDf.set(token, (this.conceptDf.get(token) ?? 0) + 1);
      return { id: card.userId, length: tokens.length, tf, concepts: own, interest, identity };
    });
    this.avgLength =
      this.docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, this.docs.length);
  }

  get size() {
    return this.docs.length;
  }

  /** 只有明确找同好的问题走这路，兴趣不会增加能力检索的分数。 */
  companions(goal: string) {
    const topic = goal.replace(/同好|一起|玩伴|搭子|伙伴|兴趣|找人|一个|想找/gu, " ");
    return this.related(topic, "interest");
  }

  related(topic: string, field: "interest" | "identity") {
    const terms = [...new Set(tokenize(topic))];
    return this.docs
      .map((doc) => ({
        id: doc.id,
        score: terms.filter((term) => doc[field].has(term)).length,
      }))
      .filter((item) => item.score > 0)
      .toSorted((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  }

  /** BM25，按分数从高到低；分数为 0 的不返回 */
  bm25(query: string, k1 = 1.2, b = 0.75): { id: string; score: number }[] {
    const terms = [...new Set(conceptTokens(query))];
    const n = this.docs.length;
    const weights = terms.map((term) => {
      const df = this.df.get(term) ?? 0;
      return { term, idf: df === 0 ? 0 : Math.log(1 + (n - df + 0.5) / (df + 0.5)) };
    });
    return this.docs
      .map((doc) => {
        let score = 0;
        for (const { term, idf } of weights) {
          const tf = doc.tf.get(term) ?? 0;
          if (tf === 0) continue;
          const norm = tf * (k1 + 1);
          const denom = tf + k1 * (1 - b + (b * doc.length) / (this.avgLength || 1));
          score += idf * (norm / denom);
        }
        return { id: doc.id, score };
      })
      .filter((x) => x.score > 0)
      .toSorted((a, b2) => b2.score - a.score || (a.id < b2.id ? -1 : 1));
  }

  /**
   * 概念匹配：查询概念与卡的概念词逐个比，取 Dice 相似度 ≥ 0.4 的最好匹配，按查询概念的稀有度加权。
   * 没有概念表时返回空。
   */
  conceptMatch(queryConcepts: readonly string[], background = ""): { id: string; score: number }[] {
    const n = this.docs.length;
    const queries = queryConcepts
      .map((concept) => ({ tokens: new Set(conceptTokens(concept, background)) }))
      .filter((q) => q.tokens.size > 0)
      .map((q) => {
        const dfs = [...q.tokens].map((t) => this.conceptDf.get(t) ?? 0);
        const rare = dfs.length ? Math.min(...dfs) : 0;
        return { ...q, weight: Math.log(1 + (n - rare + 0.5) / (rare + 0.5)) };
      });
    return this.docs
      .map((doc) => {
        let score = 0;
        for (const q of queries) {
          let best = 0;
          for (const concept of doc.concepts) {
            const shared = concept.filter((t) => q.tokens.has(t)).length;
            if (shared === 0) continue;
            const dice = (2 * shared) / (new Set(concept).size + q.tokens.size);
            if (dice > best) best = dice;
          }
          if (best >= 0.4) score += q.weight * best;
        }
        return { id: doc.id, score };
      })
      .filter((x) => x.score > 0)
      .toSorted((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  }
}

/** 倒数排名融合：只看名次，不要求各通道的分数可比 */
export function fuse(lists: readonly (readonly { id: string }[])[], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    for (const [rank, item] of list.entries()) {
      scores.set(item.id, (scores.get(item.id) ?? 0) + 1 / (k + rank + 1));
    }
  }
  return scores;
}

/** 一次召回用到的各通道排名：整句需求、每类帮助者各一路、概念匹配一路 */
export function channelsFor(
  index: RecallIndex,
  intent: Pick<Intent, "goal" | "helpKind">,
  archetypes: readonly Archetype[],
): { lists: { id: string }[][]; byArchetype: { archetype: string; list: { id: string }[] }[] } {
  const lists = [index.bm25(`${intent.goal} ${intent.helpKind}`)];
  const byArchetype = archetypes.map((archetype) => ({
    archetype: archetype.id,
    list: index.bm25(
      withSynonyms(`${archetype.description} ${archetype.concepts.join(" ")}`, intent.goal),
    ),
  }));
  lists.push(...byArchetype.map((x) => x.list));
  const concepts = archetypes.flatMap((a) => a.concepts);
  lists.push(index.conceptMatch(concepts.length ? concepts : [intent.goal], intent.goal));
  lists.push(index.related(intent.goal, "identity"));
  if (wantsCompanion(intent)) lists.push(index.companions(intent.goal));
  return { lists: lists.filter((list) => list.length > 0), byArchetype };
}

export function hybridRecall(cards: readonly MatchCard[], index: RecallIndex): Recall {
  const byId = new Map(cards.map((card) => [card.userId, card]));
  return {
    async candidates(intent, archetypes, scope) {
      const channels = channelsFor(index, intent, archetypes);
      const fused = fuse(channels.lists);
      // 名次最靠前的角度可供补评。主评始终覆盖全体合格人选。
      const home = new Map<string, { archetype: string; rank: number }>();
      for (const { archetype, list } of channels.byArchetype) {
        for (const [rank, item] of list.entries()) {
          const seen = home.get(item.id);
          if (!seen || rank < seen.rank) home.set(item.id, { archetype, rank });
        }
      }
      // 从授权名单出发。没有任何命中时仍按传入顺序交给模型。
      return [...byId.values()]
        .filter((card) => card.userId !== scope.askerId && !scope.exclude.has(card.userId))
        .flatMap((card) => allowedCard(card, { context: scope.context }) ?? [])
        .sort((a, b) => (fused.get(b.userId) ?? 0) - (fused.get(a.userId) ?? 0))
        .map((card) => {
          const archetype = home.get(card.userId)?.archetype;
          return { card, ...(archetype ? { archetype } : {}) };
        });
    },
  };
}
