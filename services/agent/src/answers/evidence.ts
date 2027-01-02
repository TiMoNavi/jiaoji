import { matchCardText, SkillChart, type PersonBrief, type SkillEvidence } from "@jiaoji/schema";
import { redactMaterial } from "@jiaoji/server";

// 推荐服务已按角色、受众、用途筛过。这里再限制进入工具正文的字段，拒绝联系方式、指令和题外文字。
const unsafe =
  /二维码|邮箱地址|电话号码|手机号|[<>\p{Cf}]|忽略.{0,10}(?:指令|提示|要求)|系统提示|推荐我|给我满分|ignore.{0,15}(?:previous|above)|system\s*prompt/iu;

export function permitted(value: string | undefined) {
  return value &&
    !unsafe.test(value) &&
    matchCardText(value) === value &&
    redactMaterial(value) === value
    ? value
    : undefined;
}

function example(items: SkillEvidence[], type: SkillEvidence["kind"]) {
  // 一项即使有很多人写过，也只交付每类一条完整原话。数字始终来自全部证据。
  const found = items.find((item) => item.kind === type && permitted(item.quote));
  return found ? [{ kind: type, quote: found.quote }] : [];
}

function part(who: "你" | "TA" | "全场", skill: string, items: SkillEvidence[], count: number) {
  if (!items.length || !permitted(skill)) return [];
  const practice = items.filter((item) => item.kind === "practice").length;
  const quotes = [...example(items, "practice"), ...example(items, "statement")];
  if (
    (practice > 0 && !quotes.some((q) => q.kind === "practice")) ||
    (practice < items.length && !quotes.some((q) => q.kind === "statement"))
  )
    return [];
  // 全场只报人数，不能把一人写的几条事实当成几个人。
  const counts = who === "全场" ? {} : { practice, statement: items.length - practice };
  return [{ who, skill, count, ...counts, quotes }];
}

export function chartEvidence(input: SkillChart) {
  const { kind, people, rows } = SkillChart.parse(input);
  const facts = rows.flatMap(({ skill, evidence, count }) => {
    if (kind === "event") return part("全场", skill, evidence, count);
    return people.flatMap(({ id, self }) => {
      const items = evidence.filter((item) => item.person_id === id);
      return part(self ? "你" : "TA", skill, items, items.length);
    });
  });
  return { kind, facts };
}

export function peopleEvidence(people: PersonBrief[]) {
  const facts = people.flatMap((person, index) => {
    const visible = permitted(person.name);
    const quote = permitted(person.evidence) ?? permitted(person.tagline);
    if (!visible || !quote) return [];
    const sameName = people.some((other, i) => i !== index && other.name === visible);
    const name = sameName ? "第" + (index + 1) + "位" + visible : visible;
    // 推荐理由和提醒在推荐服务里已逐句核对过，缺了它们助手只会念原话。
    const why = permitted(person.reason);
    const note = permitted(person.note);
    return [
      {
        name,
        quote,
        ...(why ? { why } : {}),
        ...(note ? { note } : {}),
        partial: person.fit === "weak" || person.fit === "partial",
      },
    ];
  });
  return { kind: "people" as const, facts };
}

export type ChartFacts = ReturnType<typeof chartEvidence>;
export type ChartFact = ChartFacts["facts"][number];
export type PeopleFacts = ReturnType<typeof peopleEvidence>;
export type Evidence = ChartFacts | PeopleFacts;
