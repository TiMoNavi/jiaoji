import { describe, expect, it } from "vitest";
import { RegistrationForm, RegistrationQuestion } from "@jiaoji/schema";
import { answersComplete, saveDraft, submitForm } from "../src/forms";
import {
  answers,
  badge,
  empty,
  eventId,
  form,
  many,
  options,
  owner,
  paper,
  single,
  submission,
  text,
  writing,
} from "./fixtures/registration-form";

describe("报名表边界", () => {
  it("旧场未配置或默认关闭时无需填题，启用但只有选填题也能入场", () => {
    const off = RegistrationForm.parse({ event_id: eventId, version: 1 });
    expect(off.enabled).toBe(false);
    expect(answersComplete(null, owner, null)).toBe(true);
    expect(answersComplete({ ...form, enabled: false }, owner, null)).toBe(true);
    const optional = { ...form, questions: [{ ...text, required: false }] };
    expect(answersComplete(optional, owner, null)).toBe(true);
    expect(
      submitForm(optional, owner, { ...submission, answers: [] }, empty).sheet.answers,
    ).toEqual([]);
  });

  it("最多 30 题，题目最多 120 字，选项 2 至 20 个、每项最多 80 字", () => {
    const full = { ...text, label: "题".repeat(120) };
    const items = Array.from({ length: 30 }, (_, i) => ({ ...full, id: "item" + i }));
    expect(RegistrationForm.safeParse({ ...form, questions: items }).success).toBe(true);
    expect(RegistrationForm.safeParse({ ...form, questions: [...items, single] }).success).toBe(
      false,
    );
    const choices = Array.from({ length: 20 }, (_, i) => ({
      id: "id" + i,
      label: "选".repeat(78) + i,
    }));
    expect(RegistrationQuestion.safeParse({ ...many, options: choices }).success).toBe(true);
    for (const bad of [
      { ...full, label: "题".repeat(121) },
      { ...single, options: options.slice(1) },
      { ...single, options: [...choices, options[0]] },
      { ...single, options: [...options, { id: "extra", label: "字".repeat(81) }] },
    ])
      expect(RegistrationQuestion.safeParse(bad).success).toBe(false);
  });
});

it("拒绝重复的题号、选项编号、去空格后相同的选项文字和不存在的题型", () => {
  expect(RegistrationForm.safeParse({ ...form, questions: [single, single] }).success).toBe(false);
  for (const question of [
    { ...text, options },
    { ...text, kind: "file" },
    { ...text, label: "   " },
    { ...single, options: [...options, { id: "gold", label: "绿色" }] },
    { ...many, options: [...options, { id: "green", label: " 蓝色 " }] },
  ])
    expect(RegistrationQuestion.safeParse(question).success).toBe(false);
});

it("短文本最多 500 字，不允许分行，题号和选项编号最多 64 字符", () => {
  const input = (value: string) => ({ version: 1, answers: [{ ...writing, value }] });
  expect(saveDraft(form, owner, input("字".repeat(500)), null).answers).toHaveLength(1);
  for (const value of ["字".repeat(501), "第一行\n下一行"]) {
    expect(() => saveDraft(form, owner, input(value), null)).toThrow(
      expect.objectContaining({ code: "validation_failed" }),
    );
  }
  expect(RegistrationQuestion.safeParse({ ...text, id: "a".repeat(64) }).success).toBe(true);
  expect(RegistrationQuestion.safeParse({ ...text, id: "a".repeat(65) }).success).toBe(false);
  const tooLong = { ...options[0], id: "a".repeat(65) };
  expect(
    RegistrationQuestion.safeParse({ ...single, options: [tooLong, options[1]] }).success,
  ).toBe(false);
});

it("直通或普通报名都不能跳过必答。可以保存漏答草稿，提交失败保留原值", () => {
  expect(answersComplete(form, owner, null)).toBe(false);
  const partial = { version: 1, answers: [writing] };
  const draft = saveDraft(form, owner, partial, null);
  expect(draft.status).toBe("draft");
  expect(answersComplete(form, owner, draft)).toBe(false);
  for (const missing of [[], ...answers.map((a) => answers.filter((b) => b !== a))]) {
    expect(() => submitForm(form, owner, { ...submission, answers: missing }, empty)).toThrow(
      expect.objectContaining({ code: "validation_failed" }),
    );
  }
  expect(draft.answers).toEqual(partial.answers);
});

it.each([
  [writing, ["blue"]],
  [writing, "  "],
  [badge, ["blue"]],
  [badge, "none"],
  [paper, "gold"],
  [paper, []],
  [paper, ["gold", "gold"]],
  [paper, ["gold", "none"]],
] as const)("题型、选项和空白均校验 %j %j", (current, value) => {
  const changed = answers.map((a) => (a === current ? { ...a, value } : a));
  expect(() => submitForm(form, owner, { ...submission, answers: changed }, empty)).toThrow(
    expect.objectContaining({ code: "validation_failed" }),
  );
});

it("题号重复、陌生或已停用，存草稿和提交都拒绝", () => {
  const current = {
    ...form,
    questions: [...form.questions, { ...text, id: "off", active: false }],
  };
  for (const extra of [
    writing,
    { ...writing, question_id: "off" },
    { ...writing, question_id: "new" },
  ]) {
    const input = { version: 1, answers: [...answers, extra] };
    expect(() => saveDraft(current, owner, input, null)).toThrow(
      expect.objectContaining({ code: "validation_failed" }),
    );
    expect(() => submitForm(current, owner, { ...submission, ...input }, empty)).toThrow(
      expect.objectContaining({ code: "validation_failed" }),
    );
  }
});
