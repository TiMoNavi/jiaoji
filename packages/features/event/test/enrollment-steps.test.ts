import { expect, it } from "vitest";
import type { RegistrationFormChange, RegistrationQuestion } from "@jiaoji/schema";
import { prepareAnswers, questionProblem } from "../src/enrollment/reuse";
import { destinationNote, retarget } from "../src/enrollment/targets";
import type { EnabledMine } from "../src/enrollment/read";
import { answerList, formProblem } from "../src/enrollment/answers";

const base = { active: true, required: true };
const role: RegistrationQuestion = {
  ...base,
  id: "role",
  kind: "single_choice",
  target: "role",
  label: "你现在做什么",
  options: [
    { id: "a", label: "在校学生" },
    { id: "b", label: "工程师" },
  ],
};
const skills: RegistrationQuestion = {
  ...base,
  id: "skills",
  kind: "multiple_choice",
  target: "skills",
  label: "会什么",
  options: [
    { id: "two", label: "电路" },
    { id: "one", label: "打印" },
  ],
};
const shirt = { ...base, id: "onsite", kind: "short_text", label: "T 恤尺寸" } as const;
const contact = {
  ...base,
  id: "contact",
  kind: "short_text",
  target: "contact",
  label: "现场联系人邮箱",
} as const;
const form = (...questions: RegistrationQuestion[]): RegistrationFormChange => ({
  version: 0,
  enabled: true,
  questions,
});

it("联系方式只能单独写目的，不能让主办方通过名单映射带进画像", () => {
  expect(formProblem(form(contact))).toContain("用途");
  expect(formProblem(form({ ...contact, contact_purpose: "  " }))).toContain("用途");
  expect(formProblem(form({ ...contact, contact_purpose: "寄送回执" }))).toBe("");
  expect(formProblem(form({ ...shirt, target: "role", prefill_field: "role" }))).toContain("名单");
});

it("同一资料只映射给一道已启用的题，停用旧题后才可新增", () => {
  const first = { ...shirt, target: "role" as const };
  const another = { ...first, id: "second" };
  expect(formProblem(form(first, another))).toContain("身份");
  expect(formProblem(form({ ...first, active: false }, another))).toBe("");
});

const original = { current: {}, previous: { role: "在校学生", skills: ["打印", "电路"] } };
function mine(...questions: RegistrationQuestion[]): EnabledMine {
  return {
    enabled: true,
    complete: false,
    form: { ...form(...questions), event_id: "e", version: 1 },
    sheet: null,
    prefill: [],
    submitted_versions: [],
  };
}

it("第二场只带入明确映射且内容完全吻合的身份、技能，按本场选项重建，不把旧题和联系方式填进去", () => {
  const current = mine(role, skills, shirt, { ...contact, contact_purpose: "现场核对" });
  const plan = prepareAnswers(current, original);
  expect(plan.returning).toBe(true);
  expect(plan.prompts.map((q) => q.id)).toEqual(["onsite", "contact"]);
  expect(plan.carried.get(role.id)?.source).toBe("上一场填的");
  expect(answerList(current.form, plan.values)).toEqual([
    { question_id: "role", value: "a" },
    { question_id: "skills", value: ["two", "one"] },
  ]);
  expect(destinationNote(shirt)).toContain("只给");
  expect(destinationNote(current.form.questions[3])).toContain("现场核对");
});

it("原值不能完整映射时不能悄悄丢一项，也不能因为同名就沿用", () => {
  const data = { current: {}, previous: { role: "学生", skills: ["打印", "传感器"] } };
  const plan = prepareAnswers(mine(role, skills, shirt), data);
  expect(plan.prompts).toEqual([role, skills, shirt]);
  expect(plan.values.size).toBe(0);
  expect(plan.carried.get(skills.id)?.labels).toEqual(data.previous.skills);
});

it("本场草稿优先，先前主动清空的已映射项不再补回，全部已填时直接去核对", () => {
  const current = mine(role, skills, shirt);
  current.sheet = { status: "draft", answers: [{ question_id: role.id, value: "b" }] };
  const plan = prepareAnswers(current, original);
  expect(plan.prompts[plan.start]).toBe(skills);
  expect(plan.values.get(role.id)).toBe("b");
  expect(plan.values.has(skills.id)).toBe(false);
  current.sheet.answers.push(
    { question_id: "skills", value: ["one"] },
    { question_id: shirt.id, value: "M" },
  );
  const complete = prepareAnswers(current, original);
  expect(complete.start).toBe(complete.prompts.length);
});

it("本场旧版优先，修订本人已交答卷不被别场覆盖，停用题不问", () => {
  const current = mine(role, { ...skills, active: false });
  const plan = prepareAnswers(current, { ...original, current: { role: "工程师" } });
  expect(plan.values.get(role.id)).toBe("b");
  expect(plan.prompts).toHaveLength(0);
  current.sheet = { status: "submitted", answers: [{ question_id: role.id, value: "a" }] };
  current.correction_of = "previous";
  expect(prepareAnswers(current, original).prompts).toEqual([role]);
});

it("题目用途切换清掉错误的名单预填和联系方式用途，联系方式题可按用途多设", () => {
  const mapped = retarget({ ...shirt, prefill_field: "role" }, "skills");
  expect(mapped).not.toHaveProperty("prefill_field", "role");
  const invitation = { ...contact, contact_purpose: "寄送回执" };
  expect(retarget(invitation, "organizer").contact_purpose).toBeUndefined();
  expect(
    formProblem(form(invitation, { ...contact, id: "phone", contact_purpose: "到场确认" })),
  ).toBe("");
  expect(formProblem(form({ ...shirt, label: "你的邮箱" }))).toContain("联系方式");
});

it("拒绝把联系方式填进映射字段，技能不重复，不能用空白绕过必填", () => {
  const short = { ...shirt, target: "skills" as const };
  expect(questionProblem(short, "嵌入式、打印")).toBe("");
  expect(questionProblem(short, "嵌入式,嵌入式")).toContain("重复");
  expect(questionProblem(short, "demo@example.invalid")).toContain("联系方式");
  expect(questionProblem({ ...short, target: "role" }, "x".repeat(121))).toContain("120");
  expect(questionProblem(shirt, "  ")).toContain("必答");
  expect(questionProblem({ ...short, required: false }, "")).toBe("");
});
