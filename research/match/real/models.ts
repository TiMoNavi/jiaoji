/**
 * 评测用的模型装配与词面召回（任务 41 · 真实模型评测）。
 * 模型实现在 apps/api/src/match/models.ts（线上和评测共用同一份提示词），这里只接上带缓存和预算的客户端。
 */
import {
  answerFromCards,
  createMatchModels,
  createPresenter,
} from "../../../apps/api/src/match/models";
import type { AnswerInput } from "../../../apps/api/src/match/models";
import type { MatchModels, Recall } from "../../../apps/api/src/match/pipeline";
import type { MatchCard } from "../../../apps/api/src/match/types";
import { similarity } from "../v2/baseline";
import { chat } from "./llm";

/** EVAL_THINKING=1 可打开批量评估的思考 */
export const deepseekModels = (options: { evalThinking?: boolean } = {}): MatchModels =>
  createMatchModels(chat, {
    evalThinking: options.evalThinking ?? process.env.EVAL_THINKING === "1",
  });
export const deepseekPresenter = () => createPresenter(chat);
export const deepseekAnswer = (input: AnswerInput) => answerFromCards(chat, input);

/** 词面召回：每个帮助者描述轮流取人，再加整句需求；只看“能给 + 证据”。返回顺序即召回顺序 */
export function lexicalRecall(
  cards: readonly MatchCard[],
  perQuery = 40,
): Recall & {
  last: { ids: string[] };
} {
  const text = (card: MatchCard) =>
    card.facts
      .filter((f) => f.role === "offer" || f.role === "evidence")
      .map((f) => f.text)
      .join(" ");
  const bodies = new Map(cards.map((c) => [c.userId, text(c)]));
  const state = { ids: [] as string[] };
  return {
    last: state,
    async candidates(intent, archetypes, context) {
      const queries = [
        `${intent.goal} ${intent.helpKind}`,
        ...archetypes.map((a) => `${a.description} ${a.concepts.join(" ")}`),
      ];
      const ranked = queries.map((q) =>
        cards
          .filter((c) => !context.exclude.has(c.userId))
          .map((c) => ({ id: c.userId, score: similarity(q, bodies.get(c.userId) ?? "") }))
          .toSorted((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
          .map((x) => x.id),
      );
      const chosen: string[] = [];
      const seen = new Set<string>();
      for (let rank = 0; chosen.length < perQuery && rank < cards.length; rank += 1) {
        for (const list of ranked) {
          const id = list[rank];
          if (id && !seen.has(id) && chosen.length < perQuery) {
            seen.add(id);
            chosen.push(id);
          }
        }
      }
      state.ids = chosen;
      const byId = new Map(cards.map((c) => [c.userId, c]));
      return chosen.map((id) => ({ card: byId.get(id)! }));
    },
  };
}
