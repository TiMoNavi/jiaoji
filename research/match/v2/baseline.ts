/**
 * 基线排序（任务 41 · M0）。
 *
 * D40 的规则排序依赖手写的“概念词典”，而第二版评测集的需要没有词典，所以这里重写了它的词面通道：
 * - B0 朴素关键词：提问与对方全部事实的二元词重合度；
 * - B1 角色感知：只看对方的“能给”和“证据”（D40 的 offer/seek 交叉里的词面部分）。
 * 都不含概念词典，也不含曝光控制，用来说明“只靠词面”能走多远。
 */
import type { Corpus } from "./data";
import type { NeedSpec } from "./needs";

const terms = (text: string) => {
  const clean = text.toLowerCase().replace(/[\s，。、：:,.!?？！]/gu, "");
  return new Set(
    clean.length < 2
      ? [clean]
      : Array.from(clean)
          .slice(1)
          .map((ch, i) => clean[i] + ch),
  );
};

export const similarity = (a: string, b: string) => {
  const aa = terms(a);
  const bb = terms(b);
  const shared = [...aa].filter((word) => bb.has(word)).length;
  return shared / Math.sqrt(aa.size * bb.size || 1);
};

export type Ranker = (corpus: Corpus, need: NeedSpec, askerId: string) => string[];

const ranker =
  (roles: ReadonlySet<string> | null): Ranker =>
  (corpus, need, askerId) =>
    corpus.people
      .filter(({ card }) => card.userId !== askerId)
      .map(({ card }) => {
        const text = card.facts
          .filter((fact) => roles === null || roles.has(fact.role))
          .map((fact) => fact.text)
          .join(" ");
        return { id: card.userId, score: similarity(need.query, text) };
      })
      .toSorted((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
      .map(({ id }) => id);

export const rankKeyword: Ranker = ranker(null);
export const rankRoleAware: Ranker = ranker(new Set(["offer", "evidence"]));
