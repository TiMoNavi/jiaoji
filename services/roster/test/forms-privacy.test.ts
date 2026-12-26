import { expect, it } from "vitest";
import {
  answersComplete,
  editForm,
  readAnswers,
  readPrefill,
  saveDraft,
  submitForm,
} from "../src/forms";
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
  prefill,
  submission,
  writing,
} from "./fixtures/registration-form";

it("只有已完成同场核验的本人能看名单预填，待核对、错场和管理者都看不到", () => {
  expect(readPrefill(form, owner, prefill)).toEqual([writing]);
  for (const reader of [manager, member, { ...owner, event_id: otherEvent }]) {
    expect(readPrefill(form, reader, prefill)).toEqual([]);
  }
  for (const entry of [
    null,
    { ...prefill, status: "awaiting" as const },
    { ...prefill, claimed_by: null },
    { ...prefill, event_id: otherEvent },
    { ...prefill, version: 2 },
  ])
    expect(readPrefill(form, owner, entry)).toEqual([]);
  expect(readPrefill({ ...form, enabled: false }, owner, prefill)).toEqual([]);
});

it("名单中不适用的建议不影响其余题，手工填写合法答案仍能提交", () => {
  const suggestions = [writing, { ...badge, value: "old" }, { ...paper, question_id: "retired" }];
  const source = { ...prefill, suggestions };
  expect(readPrefill(form, owner, source)).toEqual([writing]);
  const edited = { ...submission, answers: [{ ...writing, value: "版画工坊" }, badge, paper] };
  expect(submitForm(form, owner, edited, { ...empty, prefill: source }).replayed).toBe(false);
});

it("导入内容过长时只忽略坏值，其他名单字段仍须本人确认", () => {
  const source = { ...prefill, suggestions: [{ ...writing, value: "字".repeat(501) }, badge] };
  expect(readPrefill(form, owner, source)).toEqual([badge]);
  expect(() => submitForm(form, owner, submission, { ...empty, prefill: source })).toThrow(/确认/);
});

it("预填不自动成为答案。本人可以确认、重写或留在草稿中", () => {
  const context = { ...empty, prefill };
  const draft = saveDraft(form, owner, { version: 1, answers }, null);
  expect(answersComplete(form, owner, draft)).toBe(false);
  expect(() => submitForm(form, owner, submission, context)).toThrow(/确认/);
  const agreed = { ...submission, confirm_prefill: true };
  expect(() => submitForm(form, owner, { ...agreed, answers: [badge, paper] }, context)).toThrow();
  const saved = submitForm(form, owner, agreed, context);
  expect(saved.sheet.answers).toContainEqual(writing);
  const replacement = { ...writing, value: "散步工坊" };
  const changed = { ...submission, answers: [replacement, badge, paper] };
  expect(submitForm(form, owner, changed, context).sheet.answers).toContainEqual(replacement);
});

it("草稿只给本人，正式答卷只给本人和本场管理者。现场权限不算管理权", () => {
  const draft = saveDraft(form, owner, { version: 1, answers }, null);
  const { sheet } = submitForm(form, owner, submission, empty);
  expect(readAnswers(draft, owner).answers).toContainEqual(writing);
  expect(() => readAnswers(draft, manager)).toThrow();
  for (const reader of [owner, manager])
    expect(readAnswers(sheet, reader).answers).toContainEqual(writing);
  const staff = { ...member, onsite: true };
  for (const reader of [
    staff,
    member,
    { ...member, role: null },
    { ...manager, event_id: otherEvent },
    { ...owner, event_id: otherEvent },
  ]) {
    expect(() => readAnswers(sheet, reader)).toThrow(
      expect.objectContaining({ code: "forbidden" }),
    );
  }
  const page = readAnswers(sheet, manager);
  page.answers.length = 0;
  expect(sheet.answers).toHaveLength(3);
});

it("浏览器不能自报本人、管理者或完成状态，也不能将答案设为公开资料", () => {
  for (const extra of [
    { user_id: member.user_id },
    { role: "organizer" },
    { complete: true },
    { public_page: true },
  ]) {
    expect(() => submitForm(form, owner, { ...submission, ...extra }, empty)).toThrow();
  }
  const foreign = { ...owner, event_id: otherEvent };
  expect(() => saveDraft(form, foreign, { version: 1, answers }, null)).toThrow();
  expect(() => submitForm(form, foreign, submission, empty)).toThrow();
  expect(() => editForm(form, member, { version: 1, enabled: false, questions: [] })).toThrow(
    /管理/,
  );
  expect(() => editForm(form, { ...manager, event_id: otherEvent }, {})).toThrow();
});

it("错误不回显答案，供报名核对的结果只返回布尔值", () => {
  const secret = "不外传的班级信息";
  expect.assertions(3);
  try {
    submitForm(
      form,
      owner,
      { ...submission, answers: [writing, { ...badge, value: secret }, paper] },
      empty,
    );
  } catch (error) {
    expect(String(error)).not.toContain(secret);
    expect(JSON.stringify(error)).not.toContain(secret);
  }
  const { sheet } = submitForm(form, owner, submission, empty);
  expect(answersComplete(form, owner, sheet)).toBe(true);
});
