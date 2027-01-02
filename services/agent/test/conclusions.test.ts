import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { SkillChart, SkillEvidence, PersonBrief } from "@jiaoji/schema";
import { chartEvidence, checkedAnswer, peopleEvidence } from "../src/answers";
import { card, chart, workshop } from "./chart-harness";

const members = ["甲", "乙", "丙"].map((name) => ({ id: randomUUID(), name, self: false }));
function fact(index: number, quote: string, kind: SkillEvidence["kind"] = "practice") {
  return {
    person_id: members[index]!.id,
    fact_id: randomUUID(),
    quote,
    kind,
    source: "已发布画像",
  };
}
const rows = [
  {
    skill: "产品设计",
    count: 3,
    evidence: [
      fact(0, "我做过产品设计"),
      fact(1, "我会产品设计", "statement"),
      fact(2, "我做过产品设计"),
      fact(2, "我会产品设计", "statement"),
    ],
  },
  { skill: "手绘", count: 2, evidence: [fact(1, "我会手绘", "statement"), fact(2, "我做过手绘")] },
  { skill: "财务分析", count: 1, evidence: [fact(0, "我会财务分析", "statement")] },
];
const event = { kind: "event" as const, people: members, rows };
const question = "给我看全场能力图，有多少人提到了产品设计和财务分析？";
const data = chartEvidence(event);

it("全场不带身份信息，只用程序按人去重后的数字，能原样交付合格句子", () => {
  const answer = "全场有3人写了产品设计，1人提到财务分析。";
  expect(checkedAnswer(data, answer, question)).toBe(answer);
  expect(JSON.stringify(data)).not.toMatch(/甲|乙|丙|fact_id|person_id/u);
  expect(data.facts[0]?.quotes).toHaveLength(2);
  expect(() => chartEvidence({ ...event, rows: [{ ...rows[0]!, count: 4 }] })).toThrow();
});

it.each([
  "全场有3人写了产品设计，2人提到财务分析。",
  "全场有1人写了产品设计，3人提到财务分析。",
  "全场有三人写了产品设计，九人提到财务分析。",
])("全场错数字时按程序人数回答本次点名的两项 %s", (text) => {
  expect(checkedAnswer(data, text, question)).toBe(
    "全场有3人写了产品设计。全场有1人写了财务分析。",
  );
});

it.each([
  "全场有3人写了产品设计，2人提到手绘。",
  "全场有3人写了产品设计。大家都不会财务分析。",
  "全场有3人写了产品设计。" + "已展示。".repeat(20),
])("漏项或夹带推测只列可核验的原始数据 %s", (text) => {
  expect(checkedAnswer(data, text, question)).toBe("产品设计 · 3人，财务分析 · 1人");
});

it("个人和双方按人核对实作与自述，不能调换、混算或拔高", () => {
  const person: SkillChart = {
    kind: "person",
    people: [members[0]!],
    rows: [
      { skill: "室内定位", count: 1, evidence: [fact(0, "我做过室内定位")] },
      { skill: "看日志", count: 1, evidence: [fact(0, "我会看日志", "statement")] },
    ],
  };
  const single = chartEvidence(person);
  const text = "TA做过室内定位，看日志目前只有本人自述，可以当面问问。";
  expect(checkedAnswer(single, text)).toBe(text);
  const facts = checkedAnswer(single, "TA做过看日志。");
  expect(facts).toContain("我会看日志");
  expect(facts).not.toContain("做过看日志");
  const pair = chartEvidence({
    kind: "pair",
    people: [{ ...members[1]!, self: true }, ...person.people],
    rows: [...person.rows, { skill: "外壳", count: 1, evidence: [fact(1, "我做过外壳")] }],
  });
  const answer = "你做过外壳，TA做过室内定位。可以聊聊怎么分工。";
  expect(checkedAnswer(pair, answer)).toBe(answer);
  expect(checkedAnswer(pair, "你做过室内定位，TA做过外壳。")).toBe(
    "TA「我做过室内定位」，你「我做过外壳」",
  );
});

function activities() {
  const practice = fact(0, "我负责声音剪辑，参与了编曲，协助了布景。");
  const selfReport = fact(0, "我会声音剪辑，也会编曲。", "statement");
  return chartEvidence({
    kind: "person",
    people: [members[0]!],
    rows: [
      { skill: "声音剪辑", count: 2, evidence: [practice, selfReport] },
      { skill: "编曲", count: 2, evidence: [practice, selfReport] },
      { skill: "布景", count: 1, evidence: [practice] },
      { skill: "道具设计", count: 1, evidence: [fact(0, "我会道具设计", "statement")] },
    ],
  });
}

it("个人图优先分别说明实作与纯自述，按原话区分参与和协助", () => {
  const data = activities();
  const summary = checkedAnswer(data, "TA做过声音剪辑。", "做过哪些事，哪些只有自述？");
  expect(summary).toMatch(/负责声音剪辑.*我会道具设计/u);
  const unsupported = checkedAnswer(data, "TA独立完成了编曲和布景。", "想看编曲和布景");
  expect(unsupported).toMatch(/参与了编曲.*协助了布景/u);
  expect(unsupported).not.toContain("独立");
  expect(checkedAnswer(data, "TA做过道具设计。", "看看编曲")).toContain("参与了编曲");
});

it("优先保留模型与原话吻合的人物和实作，错误的归属或额外推测不照抄", () => {
  const data = chartEvidence({
    kind: "pair",
    people: [{ ...members[1]!, self: true }, members[0]!],
    rows: [
      { skill: "声音剪辑", count: 1, evidence: [fact(1, "我负责声音剪辑")] },
      { skill: "展架", count: 1, evidence: [fact(0, "我设计过展架")] },
      { skill: "手绘地图", count: 1, evidence: [fact(0, "我做过手绘地图")] },
    ],
  });
  const correct = "你「我负责声音剪辑」，TA「我做过手绘地图」";
  const raw = "你做过声音剪辑。TA做过手绘地图，也设计过展架，愿意来指导你。";
  expect(checkedAnswer(data, raw)).toBe(correct);
  expect(checkedAnswer(data, raw, "想和TA聊展架")).toContain("TA「我设计过展架」");
  const corrected = checkedAnswer(data, "你做过手绘地图，TA设计过声音剪辑。");
  expect(corrected).not.toMatch(/你做过手绘地图|TA设计过声音剪辑/u);
  expect(corrected).toContain("你「我负责声音剪辑」");
});

it("明确问条数或数字出错时按程序报实作和自述各几条", () => {
  const counts = "TA的声音剪辑有2条依据，其中1条是做过的事，1条是自述。";
  expect(checkedAnswer(activities(), "TA有剪辑经验。", "声音剪辑有几条？")).toBe(counts);
  expect(checkedAnswer(activities(), "TA做过9次声音剪辑。", "声音剪辑怎么样？")).toBe(counts);
});

it("找人只引用同一人可用的原话，拒绝改数字、联系方式、评分、错人或按钮说明", () => {
  const peer: PersonBrief = {
    id: randomUUID(),
    name: "乔木",
    tagline: "",
    tags: [],
    evidence: "调过楼里的蓝牙定位",
  };
  const data = peopleEvidence([
    peer,
    { ...peer, name: "河谷", evidence: "邮箱 test@example.invalid" },
  ]);
  const answer = "先看乔木，TA调过楼里的蓝牙定位。";
  expect(checkedAnswer(data, answer)).toBe(answer);
  expect(JSON.stringify(data)).not.toMatch(/河谷|example|invalid/);
  for (const bad of [
    "河谷调过楼里的蓝牙定位。",
    "乔木第一，满分。",
    "点开卡片。",
    "乔木调过3层楼的蓝牙定位。",
  ]) {
    expect(checkedAnswer(data, bad)).toBe("乔木「调过楼里的蓝牙定位」");
  }
});

it("整轮核对后才交付，图表原话与结论不在模型历史或回放缓存中", async () => {
  const room = workshop();
  await room.submit("找会收音的人", { answer: "看看这位。", before: card(room) });
  const result = await room.submit("请详细展示第一位的能力图", {
    answer: "TA做过收音。",
    before: chart(room, "person"),
  });
  expect(result.deltas).toEqual(["TA做过收音。"]);
  expect(JSON.stringify(room.events)).not.toContain("收音");
  expect(
    room.history.filter((entry) => entry.role === "assistant").map((entry) => entry.content),
  ).not.toContain(result.answer);
});

it("完整引文不在引号外再加句号，原话和被选中的人都保留", () => {
  const people = members.slice(0, 2).map(({ id, name }) => ({
    id,
    name,
    tagline: "",
    tags: [],
    evidence: "我做过木工，设计过展架。",
  }));
  const data = peopleEvidence(people);
  const answer = "先看乙，TA写过「我做过木工，设计过展架。」";
  expect(checkedAnswer(data, answer)).toBe(answer);
  expect(checkedAnswer(data, "已完成")).toBe("甲「我做过木工，设计过展架。」");
});

it("两人同名时按卡片顺序说清人选，不能只说名字", () => {
  const people = members.slice(0, 2).map(({ id }, i) => ({
    id,
    name: "新叶",
    tagline: "",
    tags: [],
    evidence: i ? "设计过展板" : "写过讲稿",
  }));
  const data = peopleEvidence(people);
  expect(checkedAnswer(data, "先看新叶，TA写过讲稿。")).toContain("第1位新叶");
  expect(checkedAnswer(data, "先看第2位新叶，TA设计过展板。")).toBe(
    "先看第2位新叶，TA设计过展板。",
  );
});

it("未提供可引用依据的一方只说明无法核实，不断言没有相关经验", () => {
  const data = chartEvidence({
    kind: "pair",
    people: [{ ...members[1]!, self: true }, members[0]!],
    rows: [{ skill: "灯光", count: 1, evidence: [fact(0, "我调试过灯光")] }],
  });
  expect(checkedAnswer(data, "你没做过灯光。")).toBe("TA「我调试过灯光」");
});

it("没有出图时拒绝语里夹带的姓名和数字不能显示或进入历史", async () => {
  const room = workshop();
  for (const answer of [
    "暂时无法画图。全场有9人做过收音。",
    "请问要看木桥做过的灯光吗？",
    "能力图未开放，木桥会收音。",
  ]) {
    for (const purpose of ["activity", "people"] as const) {
      const result = await room.submit("给我画全场技能图", { answer, purpose });
      expect(result.answer).not.toMatch(/收音|木桥|9人|灯光/u);
    }
  }
  expect(JSON.stringify(room.history)).not.toMatch(/收音|木桥|9人|灯光/u);
});

it.each(["match.find", "ui.show_skills"])("本轮 %s 失败时不允许捏造姓名和人数", async (tool) => {
  const room = workshop();
  const result = await room.submit("这场有哪些人适合交流？", {
    answer: "先看新叶，TA做过灯光。全场有9人做过收音。",
    before: () =>
      room.append({
        type: "tool.finished",
        data: { tool, call_id: randomUUID(), ok: false, summary: "失败" },
      }),
  });
  expect(result.answer).not.toMatch(/收音|新叶|灯光/u);
  expect(result.answer).toMatch(/重新|稍后/u);
});

it("同轮存在多张图时只复核最后一张，不能让前一张的结论跟到另一位身上", async () => {
  const room = workshop();
  const result = await room.submit("给我看看全场技能分布图", {
    answer: "全场有1人写了收音。",
    before: async () => {
      await chart(room, "event")();
      await chart(room, "person")();
    },
  });
  expect(result.answer).toContain("重新提问");
  expect(result.answer).not.toContain("收音");
});
