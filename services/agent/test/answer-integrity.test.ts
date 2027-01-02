import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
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
import type { Reviewer } from "../src/answers/reviewer";
import { card, chart, first, pass, workshop } from "./chart-harness";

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

const flag =
  (wrong: string, reply: string): Reviewer =>
  async () => ({ ok: false, wrong, reply });

it.each([
  [event, "这场写过手绘的有2人。"],
  [event, "画画的人不缺，手绘有2人写了，灯光只有1人，想找得趁早。"],
  [pair, "你会画，TA 管灯光，凑一起能做个晚上才看得见的小展。"],
  [pair, "你做过手绘，TA写过「我负责灯光」。"],
] as const)("核对通过的回答一字不改，回放也还原成同一句 %#", async (data, raw) => {
  const result = await chartReply(pass, data, raw);
  expect(result.text).toBe(raw);
  expect(JSON.stringify(result.passage)).not.toMatch(/手绘|我负责|我做过/u);
  expect(restoreReply(data, result.passage)).toBe(raw);
});

it("只有指出错在哪几个字才改，挑不出原文里的错就是在改文风，保留原话", async () => {
  const data = peopleEvidence([{ ...peer, evidence: "我做过手绘", tags: [], tagline: "" }]);
  const raw = "先找乔木，TA 独立办过画展。";
  const reply = "先找乔木，TA 做过手绘，你可以请 TA 看看草图。";
  expect(await checkedAnswer(flag("独立办过画展", reply), data, raw)).toBe(reply);
  for (const wrong of ["", "这句话不够正式"])
    expect(await checkedAnswer(flag(wrong, reply), data, raw)).toBe(raw);
});

it.each([
  ["改动过的引文", "TA 写过「我一个人负责了所有灯光」。"],
  ["对不上的人数", "这场有 9 人写了手绘。"],
  ["联系方式", "直接加 TA 电话 13800000000。"],
  ["内部编号", "先看 " + randomUUID() + "。"],
])("程序能确定的错不听核对助手放行 %s", async (_name, raw) => {
  for (const data of [event, pair]) {
    if (data === pair && raw.includes("9 人")) continue;
    const review = vi.fn(pass);
    const answer = await checkedAnswer(review, data, raw);
    expect(review.mock.calls[0]?.[0].problem).toBeTruthy();
    expect(answer).not.toBe(raw);
    expect(answer).not.toMatch(/9 人|1380|一个人负责/u);
  }
});

it("没配核对、核对出错或改完仍不对时，给一句完整的话，不发没核对过的内容", async () => {
  const raw = "乔木独立办过画展。";
  const person = { ...peer, evidence: "我做过手绘", tags: [], tagline: "" };
  const broken: Reviewer = async () => {
    throw new Error("上游中断");
  };
  for (const reviewer of [undefined, broken, flag("独立", "加我微信 wx:demo-33 细聊")]) {
    expect(await checkedAnswer(reviewer, peopleEvidence([person]), raw)).toBe(
      "可以先认识一下乔木。TA 自己写的是「我做过手绘」。",
    );
    expect(
      await checkedAnswer(reviewer, peopleEvidence([{ ...person, reason: "TA 画过展板。" }]), raw),
    ).toBe("可以先认识一下乔木。TA 画过展板。");
  }
  expect(await checkedAnswer(undefined, event, "随便说说", "有几个人写了灯光？")).toBe(
    "这场有 1 人写了灯光。",
  );
  expect(await checkedAnswer(undefined, pair, "随便说说")).toBe(
    "你自己写的是「我做过手绘」。TA 自己写的是「我负责灯光」。",
  );
});

it("核对助手拿到问题、全部依据和推荐理由，没有账号和成员编号", async () => {
  const review = vi.fn(pass);
  const person = { ...peer, evidence: "我做过手绘", reason: "TA 画过展板。", note: "还在学。" };
  const data = peopleEvidence([{ ...person, tags: [], tagline: "", fit: "partial" }]);
  await checkedAnswer(review, data, "乔木可以聊。", "找会画画的");
  expect(review).toHaveBeenCalledWith(
    expect.objectContaining({ question: "找会画画的", text: "乔木可以聊。" }),
  );
  expect(data.facts).toEqual([
    { name: "乔木", quote: "我做过手绘", why: "TA 画过展板。", note: "还在学。", partial: true },
  ]);
  expect(JSON.stringify(review.mock.calls)).not.toContain(peer.id);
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
])("没查过资料又没核对过，不能把回答送给页面或写入历史 %s", async (question, answer) => {
  const room = workshop({});
  const result = await room.submit(question, { answer });
  expect(result.answer).not.toBe(answer);
  expect(result.answer).toMatch(/再/u);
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
  const room = workshop({ reviewer: flag("擅长离线存储的陆寻", "陆寻可能合适，问问 TA？") });
  const answer = "你希望和擅长离线存储的陆寻聊聊吗？";
  const result = await room.submit("帮我推荐擅长离线存储的伙伴", { answer });
  expect(result.answer).toMatch(/说具体一点/u);
  expect(JSON.stringify(room.events)).not.toContain("陆寻");
});

it.each([
  ["谁会主讲开发？", "新叶会主讲开发。", "activity.schedule"],
  ["说说第一位的经历。", "新叶做过木工。", "match.ask_about"],
  ["比较第一位和第二位的经历。", "新叶做过木工。", "match.compare"],
] as const)("有权查看的本轮查询可回答 %s，工具失败时不照抄人名", async (question, answer, tool) => {
  const room = workshop({});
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

it("开放式询问分布保留正确原文，比较两个候选不触发本人与他人的对照图", async () => {
  const raw = "手绘有2人提到，灯光是1人。";
  for (const question of ["全场能力分布怎么样？", "全场的能力分布是什么样的？"]) {
    expect(await checkedAnswer(pass, event, raw, question)).toBe(raw);
  }
  for (const question of ["比较第一位和第二位的经历", "第一位和第二位哪个比较合适？"]) {
    expect(requestedChart(question)).toBeUndefined();
  }
});

it("仅能问活动的入口也要等本轮查询成功，浏览空名单不授权找人结论", async () => {
  const room = workshop({});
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

it("紧张、闲聊和接着聊前面推荐的人都能正常回答，核对时带上最近那批简卡", async () => {
  const review = vi.fn(pass);
  const room = workshop({ reviewer: review });
  const calm = "正常。找个也在东张西望的，看谁会心一笑，就去搭句话。";
  expect((await room.submit("一个人来有点紧张，怎么开口？", { answer: calm })).answer).toBe(calm);
  const quoted = { ...first, evidence: "我做过收音", tagline: "", tags: [] };
  await room.submit("找会收音的人", { answer: "木桥可以聊。", before: card(room, [quoted]) });
  const answer = "先夸一句 TA 做过的收音，再问怎么躲开风声。";
  expect((await room.submit("那我怎么跟 TA 开口？", { answer })).answer).toBe(answer);
  const last = review.mock.calls.at(-1)![0];
  expect(last.data?.facts).toEqual([expect.objectContaining({ name: "木桥" })]);
  expect(last.note).not.toContain("申请窗");
  await room.submit("就找 TA 聊", {
    answer: "木桥的申请窗开好了，改完点“发送申请”，推荐你先提做过的木工。",
    before: () =>
      room.append({
        type: "tool.finished",
        data: { tool: "match.introduce", call_id: randomUUID(), ok: true, summary: "已打开" },
      }),
  });
  expect(review.mock.calls.at(-1)![0].note).toContain("申请窗这一轮已经打开，申请还没有发出");
});
