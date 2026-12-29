import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { SkillEvidence } from "@jiaoji/schema";
import {
  chartEvidence,
  chartReply,
  checkedAnswer,
  peopleEvidence,
  restoreReply,
} from "../src/answers";
import { toolSummary } from "../src/answers/tools";
import { isEventFactQuestion } from "../src/event-question";
import { requestedChart } from "../src/chart-turn";
import { card, chart, first, workshop } from "./chart-harness";

const viewer = { id: randomUUID(), name: "你", self: true };
const peer = { id: randomUUID(), name: "乔木", self: false };
const other = { id: randomUUID(), name: "新叶", self: false };
function record(owner: string, quote: string, kind: SkillEvidence["kind"] = "practice") {
  return { person_id: owner, fact_id: randomUUID(), source: "公开作品", quote, kind };
}
const drawing = record(viewer.id, "我做过手绘");
const light = record(peer.id, "我负责灯光");
const pair = chartEvidence({
  kind: "pair",
  people: [viewer, peer],
  rows: [
    { skill: "手绘", count: 1, evidence: [drawing] },
    { skill: "灯光", count: 1, evidence: [light] },
  ],
});
const event = chartEvidence({
  kind: "event",
  people: [peer, other],
  rows: [
    {
      skill: "手绘",
      count: 2,
      evidence: [record(peer.id, "我会手绘", "statement"), record(other.id, "我做过手绘")],
    },
    { skill: "灯光", count: 1, evidence: [light] },
  ],
});

it.each([
  [event, "这场写过手绘的有2人。"],
  [event, "手绘有2人提到，灯光是1人。"],
  [pair, "手绘是你做过的，灯光是TA做过的。"],
  [pair, "你做过手绘。TA负责灯光，可以聊聊分工。"],
  [pair, "你做过手绘，TA写过「我负责灯光」。"],
] as const)("合乎数据的自然回答按原文还原，无须预定句式 %#", (data, raw) => {
  const result = chartReply(data, raw);
  expect(result.text).toBe(raw);
  expect(result.passage).toBeDefined();
  expect(JSON.stringify(result.passage)).not.toMatch(/手绘|灯光|我负责|我做过/u);
  expect(restoreReply(data, result.passage!)).toBe(raw);
});

it("找人用同一人的名字和原文，原话在名字前后都可用", () => {
  const data = peopleEvidence([{ ...peer, evidence: "我做过手绘", tags: [], tagline: "" }]);
  for (const raw of ["乔木做过手绘，值得先聊聊。", "先找乔木吧，TA写过「我做过手绘」。"]) {
    expect(checkedAnswer(data, raw)).toBe(raw);
  }
  expect(checkedAnswer(data, "新叶做过手绘，值得先聊聊。")).not.toContain("新叶");
});

it.each([
  "你做过灯光，TA做过手绘。",
  "你做过手绘，TA独立完成灯光设计。",
  "你做过手绘，TA负责灯光并获得了冠军。",
  "你写过「我负责灯光」，TA写过「我做过手绘」。",
  "你和TA都做过灯光。",
])("原文和人数看着相似也不能调换归属或增加成果 %s", (wrong) => {
  const result = chartReply(pair, wrong);
  expect(result.text).not.toBe(wrong);
  expect(result.text).not.toMatch(/冠军|独立完成|TA做过手绘|你做过灯光/u);
  expect(restoreReply(pair, result.passage!)).toBe(result.text);
});

it("只有数字出错时程序按数据纠正数字，技能未出现时不拿别的项来答", () => {
  const result = chartReply(event, "手绘是1人，灯光有2人。", "全场有几个人写了手绘和灯光？");
  expect(result.text).toBe("全场有2人写了手绘。全场有1人写了灯光。");
  expect(restoreReply(event, result.passage!)).toBe(result.text);
  for (const raw of ["手绘有-2人写了。", "手绘有二三人写了。", "灯光有1条依据。"]) {
    expect(checkedAnswer(event, raw)).not.toBe(raw);
  }
  for (const question of ["这场有多少人会录音？", "全场录音有几人？", "全场有多少人提到录音？"]) {
    const reply = checkedAnswer(event, "全场有2人写了手绘。", question);
    expect(reply).not.toMatch(/手绘|灯光|2人/u);
    expect(reply).toContain("无法判断");
  }
});

it("用户点明一位后可用代词追问，换一批简卡后不沿用旧目标", async () => {
  const room = workshop();
  await room.submit("找会收音的人", { answer: "看看这两位。", before: card(room) });
  for (const question of ["我和TA的对照图", "看看他的能力图", "我和 TA 呢？"]) {
    const result = await room.submit(question, {
      answer: "全场有9人写过手绘。",
      before: chart(room, "event"),
    });
    expect(result.answer).toContain("第几位");
    expect(result.messages).toHaveLength(0);
  }
  const result = await room.submit("分析一下第一位。", {
    answer: "TA做过收音。",
    before: chart(room, "person"),
  });
  expect(result.answer).toBe("TA做过收音。");
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "person", person_id: first.id });
  await room.submit("我和 TA 呢？", {
    answer: "你做过木工，TA做过收音。",
    before: chart(room, "pair"),
  });
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "pair", person_id: first.id });
  await room.submit("换一批", { answer: "请看。", before: card(room) });
  expect((await room.submit("我和 TA 呢？", { answer: "凭空回答" })).messages).toHaveLength(0);
});

it.each([
  ["帮我找会收音的人", "先看新叶，TA写过「我做过收音」。"],
  ["这场有多少人会收音？", "会收音的有9人。"],
  ["本场有多少人写了收音？", "收音有9人。"],
  ["给我找做图表设计的同行", "这两位图表设计师都做过可视化。"],
  ["找个展台设计师", "推荐山谷，TA会搭展台。"],
  ["推荐一个擅长调色的", "新叶擅长调色。"],
  ["有没有做过灯光的？", "新叶做过灯光。"],
  ["有会木工的吗", "乔木会木工。"],
  ["帮我找木工", "新叶做过木工。"],
  ["这场有人会木工吗？", "新叶做过木工。"],
  ["谁懂木工？", "新叶懂木工。"],
  ["有没有做过木工的成员？", "新叶做过木工。"],
])("缺少本轮核对不能把回答送给页面或写入历史 %s", async (question, answer) => {
  const room = workshop();
  const result = await room.submit(question, { answer });
  expect(result.answer).not.toBe(answer);
  expect(result.answer).toMatch(/重新|稍后/u);
  expect(JSON.stringify(room.events)).not.toContain(answer);
  expect(room.history.some((row) => row.content === answer)).toBe(false);
  if (question.includes("多少人")) {
    expect(isEventFactQuestion(question)).toBe(false);
    expect(requestedChart(question)).toBe("event");
    expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "event" });
  }
});

it("保留正常日程、报名人数与纯澄清，活动名称来自已有能力目录", async () => {
  const room = workshop();
  expect(isEventFactQuestion("这场有多少人报名？")).toBe(true);
  expect(isEventFactQuestion("这场大会有多少人报名？")).toBe(true);
  expect(isEventFactQuestion("本场活动会有多少人？")).toBe(true);
  expect(requestedChart("全场手绘有几人？")).toBe("event");
  expect(toolSummary("activity.schedule", true)).toBe("查了日程");
  expect(toolSummary("activity.schedule")).toBe("正在查日程");
  for (const [question, answer] of [
    ["这场有多少人报名？", "这场有9人报名。"],
    ["全场共有多少人报名？", "这场大会已有9人报名。"],
    ["上一张图表如何解读？", "实心格表示有亲手做过的记录。"],
    ["有没有人报名？", "已经有9人报名。"],
    ["全场签到有多少人？", "这场有9人签到。"],
    ["全场已经组队的有几个人？", "这场有9人已组队。"],
    ["这个队会有几个人来？", "队伍里有9人。"],
    ["请问下个环节几点开始？", "下个环节在下午三点开始。"],
    ["帮我找人", "你希望对方擅长哪方面？"],
  ] as const) {
    expect(requestedChart(question)).toBeUndefined();
    expect((await room.submit(question, { answer })).answer).toBe(answer);
  }
});

it("不能用澄清提问带出没有依据的人名", async () => {
  const room = workshop();
  const answer = "你希望和擅长离线存储的陆寻聊聊吗？";
  const result = await room.submit("帮我推荐擅长离线存储的伙伴", { answer });
  expect(result.answer).toMatch(/什么问题/u);
  expect(JSON.stringify(room.events)).not.toContain("陆寻");
});

it("同一条自述不能通过改单位、改描述或加引号变成实际经历", () => {
  const data = chartEvidence({
    kind: "person",
    people: [peer],
    rows: [{ skill: "手绘", count: 1, evidence: [record(peer.id, "我会手绘", "statement")] }],
  });
  for (const raw of [
    "TA的手绘有1条实际经验。",
    "TA的手绘有1条经验。",
    "TA的手绘有1条经历。",
    "TA的实作经历是「我会手绘」。",
    "TA的手绘有1条实践经历。",
  ]) {
    const result = chartReply(data, raw);
    expect(result.text).not.toMatch(/经验|经历|实作/u);
    expect(restoreReply(data, result.passage!)).toBe(result.text);
    expect(restoreReply(data, [raw])).toBeUndefined();
  }
});

it.each([
  ["谁会主讲开发？", "新叶会主讲开发。", "activity.schedule"],
  ["说说第一位的经历。", "新叶做过木工。", "match.ask_about"],
  ["比较第一位和第二位的经历。", "新叶做过木工。", "match.compare"],
] as const)("有权查看的本轮查询可回答 %s，工具失败时不照抄人名", async (question, answer, tool) => {
  const room = workshop();
  for (const ok of [true, false]) {
    const result = await room.submit(question, {
      answer,
      before: () =>
        room.append({
          type: "tool.finished",
          data: { tool, call_id: randomUUID(), ok, summary: "查了本场资料" },
        }),
    });
    if (ok) expect(result.answer).toBe(answer);
    else expect(result.answer).not.toContain("新叶");
  }
});

it("开放式询问分布保留正确原文，比较两个候选不触发本人与他人的对照图", () => {
  const raw = "手绘有2人提到，灯光是1人。";
  for (const question of ["全场能力分布怎么样？", "全场的能力分布是什么样的？"]) {
    expect(checkedAnswer(event, raw, question)).toBe(raw);
  }
  for (const question of ["比较第一位和第二位的经历", "第一位和第二位哪个比较合适？"]) {
    expect(requestedChart(question)).toBeUndefined();
  }
});

it("仅能问活动的入口也要等本轮查询成功，浏览空名单不授权找人结论", async () => {
  const room = workshop();
  const before =
    (tool: string, ok = true) =>
    () =>
      room.append({
        type: "tool.finished",
        data: { tool, call_id: randomUUID(), ok, summary: "查了资料" },
      });
  const answer = "新叶会主讲开发。";
  for (const ok of [true, false]) {
    const result = await room.submit("谁会主讲开发？", {
      purpose: "activity",
      answer,
      before: before("activity.schedule", ok),
    });
    expect(result.answer === answer).toBe(ok);
  }
  const browse = await room.submit("帮我找会木工的人", {
    answer: "新叶做过木工。",
    before: before("match.browse"),
  });
  expect(browse.answer).not.toContain("新叶");
});
