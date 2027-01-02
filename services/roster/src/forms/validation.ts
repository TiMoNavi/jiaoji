import type { RegistrationAnswer, RegistrationForm, RegistrationQuestion } from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import type { ZodType } from "zod";
import { checkMapping } from "./mapping";

export function parseInput<T>(schema: ZodType<T>, raw: unknown, message: string) {
  const result = schema.safeParse(raw);
  if (!result.success) throw new AppError("validation_failed", message);
  return result.data;
}

export function requireVersion(current: number, requested: number) {
  if (current !== requested) {
    throw new AppError("version_conflict", "报名表已更新，请刷新并核对答案", {
      current_version: current,
    });
  }
}

export function validValue(question: RegistrationQuestion, value: RegistrationAnswer["value"]) {
  const array = Array.isArray(value);
  if (question.kind === "short_text") return !array;
  const offered = new Set(question.options.map((option) => option.id));
  if (question.kind === "single_choice") return !array && (!value || offered.has(value));
  return array && value.every((item) => offered.has(item));
}

export function validateAnswers(
  form: RegistrationForm,
  input: RegistrationAnswer[],
  mode: "draft" | "submit" | "prefill",
): RegistrationAnswer[] {
  if (!form.enabled) throw new AppError("conflict", "报名表已关闭，请返回活动继续报名");
  const active = form.questions.filter((q) => q.active);
  const questions = new Map(active.map((q) => [q.id, q]));
  const filled = new Map<string, RegistrationAnswer>();
  for (const { question_id, value } of input) {
    const question = questions.get(question_id);
    if (!question || !validValue(question, value)) {
      if (mode === "prefill") continue;
      throw new AppError("validation_failed", "题号、答案格式或选项不正确，请重新核对报名表");
    }
    if (value.length > 0) {
      if (mode === "submit") checkMapping(question, value);
      const sorted = Array.isArray(value) ? [...value].sort() : value;
      filled.set(question_id, { question_id, value: sorted });
    }
  }
  if (mode === "submit") {
    const missing = active.filter((q) => q.required && !filled.has(q.id));
    if (missing.length) {
      throw new AppError("validation_failed", "请答完必填题再提交", {
        question_ids: missing.map((q) => q.id),
      });
    }
  }
  // 题目用快照顺序，多选按选项编号排序。这样重试时调整勾选顺序也算同一份答卷。
  return active.flatMap(({ id }) => filled.get(id) ?? []);
}

export function sameQuestion(before: RegistrationQuestion, now: RegistrationQuestion) {
  if (!before.active || before.id !== now.id || before.label !== now.label) return false;
  if (before.kind !== now.kind) return false;
  if ((before.target ?? "organizer") !== (now.target ?? "organizer")) return false;
  if (before.contact_purpose !== now.contact_purpose) return false;
  if (before.kind === "short_text" || now.kind === "short_text") return true;
  const labels = new Map(before.options.map((option) => [option.id, option.label]));
  return (
    now.options.length === labels.size && now.options.every((o) => labels.get(o.id) === o.label)
  );
}
