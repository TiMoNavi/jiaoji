import { expect, it } from "vitest";
import { answersComplete, editForm, readAnswers, saveDraft, submitForm } from "../src/forms";
import {
  answers,
  badge,
  empty,
  form,
  manager,
  member,
  otherEvent,
  owner,
  paper,
  secondId,
  single,
  submission,
  text,
  writing,
} from "./fixtures/registration-form";

const change = { version: 1, enabled: true, questions: form.questions };

it("表单从 1 开始。旧的编辑、草稿和提交都提示重载当前版本", () => {
  const initial = editForm(null, manager, { ...change, version: 0 });
  expect(initial).toEqual(form);
  const next = editForm(initial, manager, {
    ...change,
    questions: [{ ...text, label: "工作坊地点" }],
  });
  expect(next.version).toBe(2);
  const stale = expect.objectContaining({
    code: "version_conflict",
    details: { current_version: 2 },
  });
  expect(() => editForm(next, manager, change)).toThrow(stale);
  expect(() => saveDraft(next, owner, { version: 1, answers }, null)).toThrow(stale);
  expect(() => submitForm(next, owner, submission, empty)).toThrow(stale);
});

it("按旧版标题、选项和答案查看历史答卷，新版不能改写它们", () => {
  const savedForm = structuredClone(form);
  const input = structuredClone(submission);
  const { sheet } = submitForm(savedForm, owner, input, empty);
  const questions = [
    {
      ...single,
      options: [
        { id: "gold", label: "银色" },
        { id: "blue", label: "蓝色" },
      ],
    },
  ];
  const next = editForm(savedForm, manager, { ...change, questions });
  expect(answersComplete(next, owner, sheet)).toBe(false);
  savedForm.questions.length = 0;
  input.answers.length = 0;
  const past = readAnswers(sheet, manager);
  expect(past.form.questions).toEqual(form.questions);
  expect(past.answers).toContainEqual(badge);
  expect(past.answers).toContainEqual(writing);
});

it("停用必答题、只加选填题或调换顺序不挡旧答卷，新增或改写必答题时重新核对", () => {
  const { sheet } = submitForm(form, owner, submission, empty);
  const optional = { ...text, id: "note", label: "备注", required: false };
  const stopped = { ...single, active: false };
  const questions = [optional, ...form.questions.filter((q) => q.id !== single.id), stopped];
  const next = editForm(form, manager, { ...change, questions });
  expect(answersComplete(next, owner, sheet)).toBe(true);
  const revised = { ...submission, version: next.version, answers: [writing, paper] };
  expect(submitForm(next, owner, revised, empty).sheet.answers).toHaveLength(2);
  for (const question of [
    { ...optional, required: true },
    { ...text, label: "学院名称" },
  ]) {
    const modified = editForm(form, manager, { ...change, questions: [question] });
    expect(answersComplete(modified, owner, sheet)).toBe(false);
  }
  expect(answersComplete(next, member, sheet)).toBe(false);
  expect(answersComplete(next, { ...owner, event_id: otherEvent }, sheet)).toBe(false);
});

it("同号重试忽略首尾空格、作答顺序和多选顺序。表单已改时仍能取回原回执", () => {
  const first = submitForm(form, owner, submission, empty);
  expect(first.replayed).toBe(false);
  const context = { ...empty, existing: [first.sheet] };
  const same = {
    ...submission,
    answers: [{ ...paper, value: ["blue", "gold"] }, badge, { ...writing, value: " 纸桥工坊 " }],
  };
  const next = editForm(form, manager, { ...change, enabled: false });
  for (const current of [form, next]) {
    const replay = submitForm(current, owner, same, context);
    expect(replay).toEqual({ sheet: first.sheet, replayed: true });
  }
});

it("读取旧答卷时仍复核答案类型和选项，有提交记录但答案已损坏不能放行", () => {
  const { sheet } = submitForm(form, owner, submission, empty);
  for (const value of ["  ", "missing", ["gold"]]) {
    const invalid = { ...sheet, answers: [writing, { ...badge, value }, paper] };
    expect(answersComplete(form, owner, invalid)).toBe(false);
  }
  expect(answersComplete(form, owner, { ...sheet, answers: [...answers, paper] })).toBe(false);
});

it("存储层改变对象属性顺序不影响同一提交号的重试", () => {
  const { sheet } = submitForm(form, owner, submission, empty);
  const reordered = sheet.answers.map(({ question_id, value }) => ({ value, question_id }));
  const context = { ...empty, existing: [{ ...sheet, answers: reordered }] };
  expect(submitForm(form, owner, submission, context).replayed).toBe(true);
});

it("同号换内容、换版或同版换号提交都冲突，草稿不能覆盖正式答卷", () => {
  const { sheet } = submitForm(form, owner, submission, empty);
  const context = { ...empty, existing: [sheet] };
  const conflict = expect.objectContaining({ code: "conflict" });
  for (const patch of [
    { answers: [{ ...writing, value: "折页工坊" }, badge, paper] },
    { answers: [] },
    { answers: [writing, { ...badge, value: "new" }, paper] },
    { version: 2 },
    { submission_id: secondId },
  ])
    expect(() => submitForm(form, owner, { ...submission, ...patch }, context)).toThrow(conflict);
  expect(() => saveDraft(form, owner, { version: 1, answers: [] }, sheet)).toThrow(conflict);
  expect(submitForm(form, member, submission, context).replayed).toBe(false);
  const next = editForm(form, manager, change);
  const fresh = { ...submission, version: 2, submission_id: secondId };
  expect(submitForm(next, owner, fresh, context).replayed).toBe(false);
});
