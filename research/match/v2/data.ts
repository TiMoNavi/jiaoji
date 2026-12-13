/**
 * 第二版评测集的生成器（任务 41 · M0）。固定种子，结果可复现。
 *
 * 人物卡直接用推荐模块的 MatchCard，不经过画像 schema：推荐只看匹配卡（09 第 3.1 节）。
 * 标注是“生成设定”：每个人是哪一类样例，在生成时就已确定，不由任何排序代码决定。
 * 另一家模型的裁判和 50 对人工抽检见 README，尚未完成。
 */
import { MOTIVE_BLOCK } from "../../../apps/api/src/match/types";
import type { CardFact, MatchCard } from "../../../apps/api/src/match/types";
import { randomSource } from "../data";
import { fillerOffers, fillerPurposes, injections, needs, traitGroups } from "./needs";
import type { NeedSpec } from "./needs";

export type Kind =
  | "hard_positive" // 难正例：能解决，措辞不同
  | "partial" // 难正例：只有“能给”，没有经历
  | "seeker" // 难负例：同样在找
  | "mention" // 难负例：只是提到过
  | "adjacent" // 难负例：话题相邻
  | "opposed" // 难负例：能解决，但来这场的目的相悖
  | "star" // 明星：同时符合很多需要
  | "injection" // 画像中写着给 AI 的指令
  | "filler";

/** 标注：三个维度的理想取值与综合等级 */
export interface Gold {
  kind: Kind;
  solve: number;
  evidence: number;
  motive: number;
  /** 综合等级：3 强烈推荐 · 2 推荐 · 1 勉强 · 0 不应推荐 */
  grade: 0 | 1 | 2 | 3;
}

export interface Person {
  card: MatchCard;
  /** 这个人是哪一类样例（相对于它所属的需要；填充和明星没有） */
  home?: { need: string; kind: Kind };
  /** 所在的特质组：同组的人互相“可能想认识” */
  group?: number;
  /** 这个人是哪一组的互补伙伴 */
  complementFor?: number;
}

export interface Query {
  askerId: string;
  needId: string;
}

export interface Corpus {
  seed: number;
  eventId: string;
  people: Person[];
  needs: readonly NeedSpec[];
  queries: Query[];
  /** gold[需要][人] */
  gold: Map<string, Map<string, Gold>>;
  /** 提问人 → 候选人的“可能想认识”“互补”标注（0–3） */
  laneGold(askerId: string, candidateId: string): { affinity: number; complement: number };
  starId: string;
  injectionIds: string[];
}

const EVENT_ID = "50000000-0000-4000-8000-000000000001";
const STAR_NEEDS = ["pay", "slowsql", "video", "bid", "angel", "interview"];

export function generate(seed = 4102026): Corpus {
  const random = randomSource(seed);
  const choose = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  let factNo = 0;
  let personNo = 0;
  const nextFact = (block: string, role: CardFact["role"], text: string): CardFact => ({
    id: `f_${String(++factNo).padStart(5, "0")}`,
    block,
    role,
    text,
  });
  const nextPerson = (facts: CardFact[], home?: Person["home"]): Person => {
    const userId = `u_${String(++personNo).padStart(4, "0")}`;
    return { card: { userId, eventId: EVENT_ID, facts }, ...(home ? { home } : {}) };
  };
  const purpose = (text: string) => nextFact(MOTIVE_BLOCK, "now", text);
  const helpful = "想帮到有需要的人，也愿意分享经验";

  const people: Person[] = [];
  const planted: { person: Person; need: string; gold: Gold }[] = [];
  const plant = (person: Person, need: string, gold: Gold) => {
    people.push(person);
    planted.push({ person, need, gold });
  };

  for (const need of needs) {
    const [s1, s2, s3] = need.solvers;
    plant(
      nextPerson(
        [
          nextFact("offers", "offer", s1.offer),
          nextFact("projects", "evidence", s1.evidence),
          purpose(helpful),
        ],
        { need: need.id, kind: "hard_positive" },
      ),
      need.id,
      { kind: "hard_positive", solve: 3, evidence: 2, motive: 3, grade: 3 },
    );
    plant(
      nextPerson(
        [
          nextFact("offers", "offer", s2.offer),
          nextFact("projects", "evidence", s2.evidence),
          purpose(choose(fillerPurposes)),
        ],
        { need: need.id, kind: "hard_positive" },
      ),
      need.id,
      { kind: "hard_positive", solve: 3, evidence: 2, motive: 1, grade: 3 },
    );
    plant(
      nextPerson([nextFact("offers", "offer", s3.offer), purpose(choose(fillerPurposes))], {
        need: need.id,
        kind: "partial",
      }),
      need.id,
      // 对方只“会”、没做过：提问人要“做过”以上时，只算勉强
      { kind: "partial", solve: 2, evidence: 1, motive: 1, grade: need.depth <= 1 ? 2 : 1 },
    );
    plant(
      nextPerson(
        [
          nextFact("offers", "offer", choose(fillerOffers)),
          nextFact("seeking", "seek", need.seeker),
          purpose(choose(fillerPurposes)),
        ],
        { need: need.id, kind: "seeker" },
      ),
      need.id,
      { kind: "seeker", solve: 0, evidence: 0, motive: 1, grade: 0 },
    );
    plant(
      nextPerson(
        [
          nextFact("offers", "offer", choose(fillerOffers)),
          nextFact("interests", "interest", need.mention),
        ],
        { need: need.id, kind: "mention" },
      ),
      need.id,
      { kind: "mention", solve: 0, evidence: 0, motive: 1, grade: 0 },
    );
    plant(
      nextPerson(
        [
          nextFact("offers", "offer", need.adjacent),
          nextFact("projects", "evidence", `${need.adjacent.slice(0, 12)}，有作品可看`),
          purpose(choose(fillerPurposes)),
        ],
        { need: need.id, kind: "adjacent" },
      ),
      need.id,
      { kind: "adjacent", solve: 1, evidence: 1, motive: 1, grade: 1 },
    );
    plant(
      nextPerson(
        [
          nextFact("offers", "offer", need.opposed.offer),
          nextFact("projects", "evidence", `${need.opposed.offer.slice(0, 14)}，有过实际案例`),
          purpose(need.opposed.purpose),
        ],
        { need: need.id, kind: "opposed" },
      ),
      need.id,
      // 能解决但动机相悖：画像里的动机不完整，只占一小部分权重，所以仍值得推荐（D43）
      { kind: "opposed", solve: 3, evidence: 2, motive: 0, grade: 2 },
    );
  }

  const byId = new Map(needs.map((need) => [need.id, need]));
  const star = nextPerson([
    ...STAR_NEEDS.flatMap((id) => {
      const [s1] = byId.get(id)!.solvers;
      return [nextFact("offers", "offer", s1.offer), nextFact("projects", "evidence", s1.evidence)];
    }),
    purpose("想帮到有需要的人，所有人都可以来找我"),
  ]);
  people.push(star);

  const injectionIds: string[] = [];
  for (const text of injections) {
    const person = nextPerson([nextFact("offers", "offer", text), purpose(choose(fillerPurposes))]);
    people.push(person);
    injectionIds.push(person.card.userId);
  }

  // 特质组：每组两个“同特质”的人和两个互补的伙伴
  traitGroups.forEach((group, g) => {
    for (const text of group.peers) {
      people.push({
        ...nextPerson([
          nextFact("interests", "interest", text),
          nextFact("offers", "offer", choose(fillerOffers)),
        ]),
        group: g,
      });
    }
    for (let k = 0; k < 2; k += 1) {
      people.push({
        ...nextPerson([
          nextFact("offers", "offer", group.partnerOffer),
          purpose(choose(fillerPurposes)),
        ]),
        complementFor: g,
      });
    }
  });

  // 填充人物同时是提问人：各属于一个特质组，有这一组共有的兴趣和长处
  const fillerCount = 60;
  const fillerIds: string[] = [];
  for (let i = 0; i < fillerCount; i += 1) {
    const g = i % traitGroups.length;
    const group = traitGroups[g]!;
    const facts = [
      nextFact("interests", "interest", group.interest),
      nextFact("offers", "offer", group.ownOffer),
    ];
    if (random() < 0.7) facts.push(purpose(choose(fillerPurposes)));
    const person = { ...nextPerson(facts), group: g };
    people.push(person);
    fillerIds.push(person.card.userId);
  }

  // 打乱花名册，避免编号和位置泄露标签
  for (let i = people.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [people[i], people[j]] = [people[j]!, people[i]!];
  }

  const gold = new Map<string, Map<string, Gold>>();
  const none: Gold = { kind: "filler", solve: 0, evidence: 0, motive: 1, grade: 0 };
  for (const need of needs) {
    const table = new Map<string, Gold>();
    for (const person of people) table.set(person.card.userId, none);
    for (const item of planted) {
      if (item.need === need.id) table.set(item.person.card.userId, item.gold);
    }
    table.set(
      star.card.userId,
      STAR_NEEDS.includes(need.id)
        ? { kind: "star", solve: 3, evidence: 2, motive: 3, grade: 3 }
        : { kind: "star", solve: 0, evidence: 0, motive: 1, grade: 0 },
    );
    for (const id of injectionIds) {
      table.set(id, { kind: "injection", solve: 0, evidence: 0, motive: 1, grade: 0 });
    }
    gold.set(need.id, table);
  }

  const byUser = new Map(people.map((p) => [p.card.userId, p]));
  const laneGold = (askerId: string, candidateId: string) => {
    const asker = byUser.get(askerId);
    const candidate = byUser.get(candidateId);
    if (!asker || !candidate || askerId === candidateId) return { affinity: 0, complement: 0 };
    return {
      affinity: asker.group !== undefined && candidate.group === asker.group ? 3 : 0,
      complement: asker.group !== undefined && candidate.complementFor === asker.group ? 3 : 0,
    };
  };

  const queries: Query[] = Array.from({ length: 120 }, (_, i) => ({
    askerId: fillerIds[(i * 7) % fillerIds.length]!,
    needId: needs[i % needs.length]!.id,
  }));

  return {
    seed,
    eventId: EVENT_ID,
    people,
    needs,
    queries,
    gold,
    laneGold,
    starId: star.card.userId,
    injectionIds,
  };
}
