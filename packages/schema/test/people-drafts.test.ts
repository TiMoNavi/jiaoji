import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  MatchIntroduceArgs,
  ApplicationDraftInput,
  ApplicationDraft,
  PublishProfileInput,
  StoryDraftInput,
  StorySummary,
  UiShowSkillsArgs,
  SkillChart,
  SkillChartRef,
  UiDirective,
  newFactId,
  capabilityOfTool,
} from "../src";

const actor = randomUUID();
const target = randomUUID();
const event = randomUUID();
const fact = newFactId();

it("主对话只能打开申请窗，不能夹带理由或发送指令", () => {
  const input = { id: target };
  expect(MatchIntroduceArgs.parse(input)).toEqual(input);
  expect(MatchIntroduceArgs.safeParse({ ...input, note: "旧稿" }).success).toBe(false);
  expect(MatchIntroduceArgs.safeParse({ ...input, send: true }).success).toBe(false);
});

it("起草只交本场推荐号，不接受前端指定的发起人、原文或发送开关", () => {
  const args = { event_id: event, target_id: target, recommendation_id: randomUUID() };
  expect(ApplicationDraftInput.parse(args)).toEqual(args);
  for (const value of [
    { user_id: actor },
    { messages: ["伪造"] },
    { send: true },
    { recommendation_id: undefined },
  ]) {
    expect(ApplicationDraftInput.safeParse({ ...args, ...value }).success).toBe(false);
  }
  const reply = { message: "一起看看转角误差吗", mine: "在做手环", theirs: "定位信号校准" };
  expect(ApplicationDraft.parse(reply)).toEqual(reply);
  expect(ApplicationDraft.safeParse({ ...reply, message: "手".repeat(81) }).success).toBe(false);
});

it("预览携带当时的账号，错格式不能当成省略，旧请求仍可解析", () => {
  const stories = { draft_version: 4, fact_ids: [fact] };
  const publish = { draft_version: 4, public_page: false };
  for (const owner_id of [null, "", "unknown", 1, {}]) {
    expect(StoryDraftInput.safeParse({ ...stories, owner_id }).success).toBe(false);
    expect(PublishProfileInput.safeParse({ ...publish, owner_id }).success).toBe(false);
  }
  for (const extra of [{}, { owner_id: actor }]) {
    expect(StoryDraftInput.parse({ ...stories, ...extra })).toEqual({ ...stories, ...extra });
    expect(PublishProfileInput.parse({ ...publish, ...extra })).toEqual({ ...publish, ...extra });
  }
});

it("确认经历必须给出本次版本、事实版本和唯一的短句，旧发布仍可读取", () => {
  const item = { fact_id: fact, rev: 2, text: "复核蓝牙定位" };
  const body = { draft_version: 4, confirmed_summaries: [item] };
  expect(PublishProfileInput.parse(body)).toMatchObject(body);
  expect(PublishProfileInput.parse({})).toEqual({ public_page: false });
  for (const extra of [{ draft_version: undefined }, { confirmed_summaries: [item, item] }])
    expect(PublishProfileInput.safeParse({ ...body, ...extra }).success).toBe(false);
  expect(StorySummary.parse("🌱".repeat(20))).toHaveLength(40);
  for (const text of ["", "多".repeat(21), "首行\n次行"])
    expect(StorySummary.safeParse(text).success).toBe(false);
  expect(StoryDraftInput.safeParse({ draft_version: 4, fact_ids: [fact, fact] }).success).toBe(
    false,
  );
});

it("图表工具只选本段对话的目标，不接受任意文字或计数，回放不带旧原话", () => {
  expect(capabilityOfTool("ui.show_skills")?.name).toBe("people.view");
  for (const args of [
    { kind: "person", position: 1 },
    { kind: "pair", person_id: target },
    { kind: "event" },
  ])
    expect(UiShowSkillsArgs.parse(args)).toEqual(args);
  for (const args of [
    { kind: "person" },
    { kind: "event", position: 1 },
    { kind: "event", count: 4 },
    { kind: "person", position: 0 },
    { kind: "pair", person_id: target, position: 1 },
    { kind: "pair", quote: "擅长", position: 1 },
  ])
    expect(UiShowSkillsArgs.safeParse(args).success).toBe(false);
  const ref = { kind: "person", person_id: target, event_id: event, conversation_id: randomUUID() };
  const entry = { directive_id: "example", tool: "ui.show_skills", args: ref };
  expect(UiDirective.parse(entry)).toEqual(entry);
  expect(SkillChartRef.safeParse({ ...ref, people: [] }).success).toBe(false);
});

it("对照左侧必须是本人，每格来自该人的一条原话，同一依据不能重复计数", () => {
  const people = [
    { id: actor, name: "自己", self: true },
    { id: target, name: "乔木", self: false },
  ];
  const practice = {
    person_id: target,
    fact_id: fact,
    kind: "practice",
    quote: "校准过蓝牙",
    source: "经历",
  };
  const row = { skill: "校准", count: 1, evidence: [practice] };
  const chart = { kind: "pair", people, rows: [row] };
  expect(SkillChart.parse(chart)).toEqual(chart);
  const eventChart = {
    kind: "event",
    people: [people[1]],
    rows: [{ ...row, evidence: [practice, { ...practice, fact_id: newFactId() }] }],
  };
  expect(SkillChart.parse(eventChart)).toEqual(eventChart);
  expect(SkillChart.safeParse({ ...eventChart, people }).success).toBe(false);
  for (const patch of [
    { people: people.slice().reverse() },
    { people: [people[0], people[0]] },
    { rows: [row, row] },
    { rows: [{ ...row, count: 2 }] },
    { rows: [{ ...row, evidence: [practice, practice] }] },
    { rows: [{ ...row, evidence: [{ ...practice, person_id: randomUUID() }] }] },
    { rows: [{ ...row, evidence: [] }] },
    { score: 10 },
  ])
    expect(SkillChart.safeParse({ ...chart, ...patch }).success).toBe(false);
});
