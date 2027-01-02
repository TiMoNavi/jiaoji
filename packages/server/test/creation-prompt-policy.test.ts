import type { DraftDescription, DraftFieldSpec } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { creationPrompt, creationSpec } from "../src/creation-draft/prompt";
import { verifyCreation } from "../src/creation-draft/verify";

const fact: DraftFieldSpec = {
  key: "experience",
  label: "个人经历",
  policy: "verbatim",
  control: "text",
  length: 80,
  required: true,
};
const spec: DraftDescription = {
  id: "sample",
  host: "event",
  title: "分享计划",
  target: "prepare_event",
  sources: ["idea"],
  questions: [],
  next: "预览",
  fields: [
    { key: "title", label: "主题", length: 32, control: "line", policy: "suggest", required: true },
    fact,
    { key: "note", label: "备注", length: 50, control: "text", policy: "manual", required: true },
  ],
};
const idea = "想和大家一起折纸";

function instructions(description: DraftDescription, requireText: string[] = []) {
  const input = { id: description.id, idea };
  return creationPrompt(description, input, {}, requireText)[0]!.content;
}

it("表单必填的本人事实在草稿里仍可省略，示例只列可起草的文案", () => {
  const prompt = instructions(spec);
  expect(prompt).toContain("必须返回非空字符串的字段为 title。");
  expect(prompt).toContain("title，主题，必填");
  expect(prompt).toContain(
    "experience，个人经历，可选，最多80字，逐字摘录本人完整原句，没说就省略",
  );
  expect(prompt).not.toContain("note");
  expect(prompt.split("\n").at(-1)).toBe('{"title":"<主题>"}');
  expect(
    verifyCreation(spec, idea, { title: "折纸工坊", experience: "教了三年折纸" })?.fields,
  ).toEqual([{ key: "title", value: "折纸工坊", origin: "ai" }]);
  expect(verifyCreation(spec, idea, {})).toBeUndefined();
});

it("只有原话字段时，提示有依据就摘录，没有就返回空对象", () => {
  const factsOnly = { ...spec, fields: [fact] };
  const prompt = instructions(factsOnly);
  expect(prompt).not.toMatch(/必须返回非空字符串|必填|尖括号|<个人经历>/u);
  expect(prompt).toContain("所有字段均可省略");
  expect(prompt).toContain("有符合要求的本人原话时，按字段名返回完整原句");
  expect(prompt).toContain("没有可摘录的原话时返回空对象 {}");
  const quote = "我只试折过一次纸桥。";
  expect(verifyCreation(factsOnly, quote, { experience: quote })?.fields).toEqual([
    { key: "experience", value: quote, quote, origin: "said" },
  ]);
});

it("没有强制项时仍可示范可选文案", () => {
  const optional: DraftFieldSpec = {
    ...fact,
    key: "intro",
    label: "简介",
    required: false,
    policy: "suggest",
  };
  const prompt = instructions({ ...spec, fields: [fact, optional] });
  expect(prompt).toContain("所有字段均可省略");
  expect(prompt).not.toContain("必须返回非空字符串");
  expect(prompt.split("\n").at(-1)).toBe('{"intro":"<简介>"}');
});

it("建场要求的活动简介仍需返回非空文字", () => {
  const event = creationSpec({ id: "event", idea });
  const required = ["description"];
  expect(instructions(event)).toContain("description，活动简介，可选");
  const prompt = instructions(event, required);
  expect(prompt).toContain("必须返回非空字符串的字段为 title、description。");
  expect(prompt).toContain("description，活动简介，必填");
  expect(
    verifyCreation(event, idea, { title: "折纸工坊", description: " " }, required),
  ).toBeUndefined();
  expect(
    verifyCreation(event, idea, { title: "折纸工坊", description: idea }, required)?.fields,
  ).toHaveLength(2);
});
