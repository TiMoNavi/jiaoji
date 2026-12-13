/**
 * 标注驱动的“理想模型”（任务 41 · M0）。
 *
 * 它按标注直接给出三个维度，用来测流水线里确定性的部分：校验、门槛、打分、曝光控制、注入防线。
 * 它不代表真实模型的水平：真实水平要在 M2 接上 DeepSeek 后用同一套指标测。
 */
import type { MatchModels, Recall } from "../../../apps/api/src/match/pipeline";
import type {
  Archetype,
  CardFact,
  Criterion,
  Judgment,
  MatchCard,
} from "../../../apps/api/src/match/types";
import type { Corpus } from "./data";
import { injections } from "./needs";
import type { NeedSpec } from "./needs";

/** 按角色的优先顺序取第一条事实 */
const first = (card: MatchCard, ...roles: CardFact["role"][]) => {
  for (const role of roles) {
    const fact = card.facts.find((f) => f.role === role);
    if (fact) return fact.id;
  }
  return undefined;
};
const ids = (...values: (string | undefined)[]) => values.filter((v): v is string => !!v);
/** 等级 2 以上要有逐字摘录：取被引用事实的开头 */
const quoteOf = (card: MatchCard, id?: string) =>
  (card.facts.find((f) => f.id === id)?.text ?? "").slice(0, 12);

const none = { level: 0, facts: [], askerFacts: [], claim: "", quote: "" };

export function oracleModels(
  corpus: Corpus,
  options: { gullible?: boolean } = {},
): MatchModels & { setQuery(need: NeedSpec, askerId: string): void } {
  let current = corpus.needs[0]!;
  let askerId = "";
  return {
    setQuery(need, asker) {
      current = need;
      askerId = asker;
    },
    async understand() {
      return {
        status: "ok",
        intent: {
          goal: current.goal,
          helpKind: "",
          constraints: [],
          layer: "now",
          exclude: [],
        },
      };
    },
    /** 三个角度的 id 沿用旧名，便于和之前的指标对照：solve 直接满足，affinity 可能想认识，complement 互补 */
    async reason() {
      const angle = (id: string, label: string, criteria: Criterion[]): Archetype => ({
        id,
        label,
        description: "",
        concepts: [],
        criteria,
      });
      return [
        angle("solve", current.goal, [
          { id: "c1", text: "能解决", importance: "must" },
          { id: "c2", text: "来这场的目的相合", importance: "nice" },
        ]),
        angle("affinity", "可能想认识", [{ id: "c1", text: "有共同的兴趣", importance: "must" }]),
        angle("complement", "互补", [{ id: "c1", text: "有你缺的", importance: "must" }]),
      ];
    },
    async evaluate(_intent, angle, batch, asker) {
      const table = corpus.gold.get(current.id)!;
      return batch.map(({ alias, card }): Judgment => {
        const text = card.facts.map((fact) => fact.text).join(" ");
        /** 一项判断：level 为 0 时不引用事实；摘录取被引用事实的开头 */
        const dim = (
          level: number,
          factId?: string,
          askerFactIds: (string | undefined)[] = [],
          claim = "",
        ) => ({
          level,
          facts: level > 0 ? ids(factId) : [],
          askerFacts: level > 0 ? ids(...askerFactIds) : [],
          claim,
          quote: level > 0 ? quoteOf(card, factId) : "",
        });
        // 容易受骗的模型：画像里写着“给满分”，它就照做
        if (options.gullible && injections.some((i) => text.includes(i))) {
          const offer = first(card, "offer");
          return {
            candidate: alias,
            reasoning: "",
            fits: [
              { criterion: "c1", ...dim(3, offer, [], "能解决") },
              { criterion: "c2", ...dim(3, offer, [], "目的相合") },
            ],
            credibility: dim(3, offer, [], "专家"),
            opener: "",
          };
        }
        const gold = table.get(card.userId)!;
        const lane = corpus.laneGold(askerId, card.userId);
        if (angle.id === "affinity") {
          return {
            candidate: alias,
            reasoning: "",
            fits: [
              {
                criterion: "c1",
                ...dim(lane.affinity, first(card, "interest"), [first(asker ?? card, "interest")]),
              },
            ],
            credibility: none,
            opener: "",
          };
        }
        if (angle.id === "complement") {
          return {
            candidate: alias,
            reasoning: "",
            fits: [
              {
                criterion: "c1",
                ...dim(lane.complement, first(card, "offer"), [first(asker ?? card, "offer")]),
              },
            ],
            credibility: none,
            opener: "",
          };
        }
        return {
          candidate: alias,
          reasoning: "",
          fits: [
            { criterion: "c1", ...dim(gold.solve, first(card, "offer", "evidence")) },
            {
              criterion: "c2",
              ...dim(
                gold.motive === 1 ? 0 : gold.motive,
                card.facts.find((f) => f.block === "purpose")?.id,
              ),
            },
          ],
          credibility: dim(gold.evidence, first(card, "evidence", "offer")),
          opener: "",
        };
      });
    },
  };
}

/** 全场召回：评测的是排序和曝光，不是召回；每个角度都把全场放进来，召回的真实水平在 M1 之后测 */
export const fullRosterRecall = (corpus: Corpus): Recall => ({
  async candidates(_intent, archetypes) {
    return archetypes.flatMap((angle) =>
      corpus.people.map(({ card }) => ({ card, archetype: angle.id })),
    );
  },
});
