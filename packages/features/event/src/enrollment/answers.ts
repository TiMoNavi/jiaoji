import { RegistrationFormChange } from "@jiaoji/schema";
import { mappingProblem } from "./targets";
import type { RegistrationForm, RegistrationAnswer, RegistrationQuestion } from "@jiaoji/schema";

export type AnswerValue = RegistrationAnswer["value"];
export type Values = Map<string, AnswerValue>;

export function answerList(form: RegistrationForm, values: Values): RegistrationAnswer[] {
  return form.questions.flatMap(({ id, active }) => {
    const raw = values.get(id);
    const value = typeof raw === "string" ? raw.trim() : raw;
    return active && value?.length ? [{ question_id: id, value }] : [];
  });
}

export function missingRequired(form: RegistrationForm, answers: RegistrationAnswer[]) {
  const filled = new Set(
    answers.filter((answer) => answer.value.length).map((answer) => answer.question_id),
  );
  return form.questions.find((q) => q.active && q.required && !filled.has(q.id))?.label;
}

export function requiresConsent(answers: RegistrationAnswer[], prefill: RegistrationAnswer[]) {
  return answers.some((answer) =>
    prefill.some(
      (suggestion) =>
        suggestion.question_id === answer.question_id && suggestion.value === answer.value,
    ),
  );
}

export function answerText(question: RegistrationQuestion, answers: RegistrationAnswer[]) {
  const value = answers.find((a) => a.question_id === question.id)?.value;
  if (!value?.length) return "未填写";
  if (question.kind === "short_text") return typeof value === "string" ? value : "未填写";
  const selected = new Set(Array.isArray(value) ? value : [value]);
  return (
    question.options
      .filter((option) => selected.has(option.id))
      .map((option) => option.label)
      .join("、") || "未填写"
  );
}

export function formProblem(change: RegistrationFormChange) {
  if (change.enabled && !change.questions.some((q) => q.active))
    return "请先添加或启用一道报名题。";
  const seen = new Set<string>();
  for (const [index, question] of change.questions.entries()) {
    const title = "第" + (index + 1) + "题";
    if (!question.label.trim()) return title + "还没填题目。";
    const problem = mappingProblem(question, seen);
    if (problem) return title + problem;
    if (question.kind === "short_text") continue;
    const labels = question.options.map((o) => o.label.trim());
    if (labels.length < 2 || labels.includes(""))
      return title + "需要至少两个选项，请补齐选项文字。";
    if (new Set(labels).size !== labels.length) return title + "有重复选项，请修改。";
  }
  const { version, enabled, questions } = change;
  const parsed = RegistrationFormChange.safeParse({ version, enabled, questions });
  if (parsed.success) return "";
  const message = parsed.error.issues[0]?.message;
  return message && /[\u4e00-\u9fff]/u.test(message)
    ? message
    : "请检查题目的内容和长度，再保存报名题。";
}
