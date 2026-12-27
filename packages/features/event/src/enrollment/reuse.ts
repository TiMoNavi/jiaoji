import {
  REGISTRATION_LIMITS as limits,
  RegistrationProfileFields,
  type RegistrationQuestion,
  type RegistrationReusable,
} from "@jiaoji/schema";
import type { EnabledMine } from "./read";
import type { AnswerValue, Values } from "./answers";

type Source = "本场填的" | "上一场填的";
export type Reused = { source: Source; labels: string[]; value?: AnswerValue };
type Fields = Pick<RegistrationReusable, "current" | "previous">;

function labelsFor(question: RegistrationQuestion, fields: RegistrationProfileFields) {
  if (question.target === "role" && fields.role) return [fields.role];
  if (question.target === "skills" && fields.skills?.length) return fields.skills;
}

// 不同活动的选项编号无关。只有每个原值都能原样表示时，才允许整题跳到核对。
function represent(question: RegistrationQuestion, labels: string[]): AnswerValue | undefined {
  if (question.kind === "short_text") {
    const value = labels.join("、");
    if (question.target === "skills" && labels.some((item) => /[、，,]/u.test(item))) return;
    return value.length <= limits.shortText ? value : undefined;
  }
  const choices = question.options
    .filter((item) => labels.includes(item.label.trim()))
    .map((item) => item.id);
  if (choices.length !== labels.length) return;
  if (question.kind === "multiple_choice") return choices;
  return choices.length === 1 ? choices[0] : undefined;
}

function reusable(question: RegistrationQuestion, fields: Fields): Reused | undefined {
  const own = labelsFor(question, fields.current);
  const labels = own ?? labelsFor(question, fields.previous);
  if (!labels) return;
  return { labels, source: own ? "本场填的" : "上一场填的", value: represent(question, labels) };
}

export function prepareAnswers(mine: EnabledMine, fields: Fields) {
  const active = mine.form.questions.filter((item) => item.active);
  const values: Values = new Map(
    mine.sheet?.answers.map(({ question_id, value }) => [question_id, value]),
  );
  const carried = new Map<string, Reused>();
  const prompts: RegistrationQuestion[] = [];
  for (const question of active) {
    const prior = reusable(question, fields);
    if (prior) carried.set(question.id, prior);
    if (!mine.sheet && prior?.value) values.set(question.id, prior.value);
    if (!prior?.value || !values.has(question.id) || mine.correction_of) prompts.push(question);
  }
  const resume = mine.sheet?.status === "draft";
  const start = resume ? prompts.findIndex((q) => !values.has(q.id)) : 0;
  const returning = Boolean(fields.previous.role || fields.previous.skills?.length);
  return {
    active,
    values,
    carried,
    prompts,
    returning,
    start: start === -1 ? prompts.length : start,
    resume,
  };
}

export type Prepared = ReturnType<typeof prepareAnswers>;

export function questionProblem(question: RegistrationQuestion, value?: AnswerValue) {
  const answer = typeof value === "string" ? value.trim() : value;
  if (!answer?.length) return question.required ? "请先回答这道必答题。" : "";
  if (question.kind !== "short_text" || typeof answer !== "string") return "";
  if (question.target === "role") {
    if (answer.length > limits.profileRole) return "身份最多 120 字。";
    if (!RegistrationProfileFields.safeParse({ role: answer }).success)
      return "请只写身份，不要填写联系方式。";
  }
  if (question.target !== "skills") return "";
  const parts = answer
    .split(/[、，,]/u)
    .map((item) => item.trim())
    .filter(Boolean);
  if (!parts.length) return "请写下具体的技能。";
  if (
    parts.length > limits.profileSkills ||
    parts.some((item) => item.length > limits.profileSkill)
  )
    return "最多 20 项技能，每项不超过 80 字。";
  if (new Set(parts).size !== parts.length) return "技能不能重复，请合并相同的内容。";
  return RegistrationProfileFields.safeParse({ skills: parts }).success
    ? ""
    : "请只列技能，不要填写联系方式。";
}
