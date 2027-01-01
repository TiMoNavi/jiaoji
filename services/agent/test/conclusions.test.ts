import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { SkillChart, SkillEvidence, PersonBrief } from "@jiaoji/schema";
import { chartEvidence, checkedAnswer, peopleEvidence } from "../src/answers";
import { card, chart, pass, workshop } from "./chart-harness";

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

it("全场不带身份信息，只用程序按人去重后的数字，能原样交付合格句子", async () => {
  const answer = "全场有3人写了产品设计，1人提到财务分析。";
  expect(await checkedAnswer(pass, data, answer, question)).toBe(answer);
  expect(JSON.stringify(data)).not.toMatch(/甲|乙|丙|fact_id|person_id/u);
  expect(data.facts[0]?.quotes).toHaveLength(2);
  expect(() => chartEvidence({ ...event, rows: [{ ...rows[0]!, count: 4 }] })).toThrow();
});

it("核对没通过时，按本次点名的技能报程序数出来的人数", async () => {
  expect(await checkedAnswer(pass, data, "全场有 9 人写了产品设计。", question)).toBe(
    "这场有 3 人写了产品设计， 1 人写了财务分析。",
  );
});

it("个人和双方分开交付实作与自述的条数，人不会混在一起", () => {
  const person: SkillChart = {
    kind: "person",
    people: [members[0]!],
    rows: [
      { skill: "室内定位", count: 1, evidence: [fact(0, "我做过室内定位")] },
      { skill: "看日志", count: 1, evidence: [fact(0, "我会看日志", "statement")] },
    ],
  };
  expect(chartEvidence(person).facts).toMatchObject([
    { who: "TA", skill: "室内定位", practice: 1, statement: 0 },
    { who: "TA", skill: "看日志", practice: 0, statement: 1 },
  ]);
  const pair = chartEvidence({
    kind: "pair",
    people: [{ ...members[1]!, self: true }, ...person.people],
    rows: [...person.rows, { skill: "外壳", count: 1, evidence: [fact(1, "我做过外壳")] }],
  });
  expect(pair.facts.map(({ who, skill }) => who + skill)).toEqual([
    "TA室内定位",
    "TA看日志",
    "你外壳",
  ]);
});

it("带联系方式的资料不进依据，同名的人按简卡顺序区分", () => {
  const peer: PersonBrief = {
    id: randomUUID(),
    name: "乔木",
    tagline: "",
    tags: [],
    evidence: "调过楼里的蓝牙定位",
    reason: "TA 调过定位，邮箱 test@example.invalid",
  };
  const data = peopleEvidence([peer, { ...peer, id: randomUUID(), evidence: "邮箱 a@b.invalid" }]);
  expect(data.facts).toEqual([{ name: "第1位乔木", quote: "调过楼里的蓝牙定位", partial: false }]);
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

it("没有出图时拒绝语里夹带的姓名和数字不能显示或进入历史", async () => {
  const room = workshop({});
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
  const room = workshop({});
  const result = await room.submit("这场有哪些人适合交流？", {
    answer: "先看新叶，TA做过灯光。全场有9人做过收音。",
    before: () =>
      room.append({
        type: "tool.finished",
        data: { tool, call_id: randomUUID(), ok: false, summary: "失败" },
      }),
  });
  expect(result.answer).not.toMatch(/收音|新叶|灯光/u);
  expect(result.answer).toMatch(/再/u);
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
  expect(result.answer).toContain("再说一次");
  expect(result.answer).not.toContain("收音");
});
