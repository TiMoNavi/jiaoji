import {
  RegistrationDraftInput,
  RegistrationSubmitInput,
  type RegistrationForm,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import { isDeepStrictEqual } from "node:util";
import {
  readPrefill,
  requireEvent,
  type AnswerSheet,
  type DraftSheet,
  type FormActor,
  type FormPrefill,
  type SubmittedSheet,
} from "./access";
import {
  parseInput,
  requireVersion,
  sameQuestion,
  validateAnswers,
  validValue,
} from "./validation";

/** 在同一事务中按本场本人查询同号或同版的已交答卷，并传入服务端核验结果。 */
export type SubmitContext = {
  existing: readonly SubmittedSheet[];
  prefill: FormPrefill | null;
  mayCorrect?: boolean;
};

function belongsTo(sheet: AnswerSheet, actor: FormActor) {
  return sheet.form.event_id === actor.event_id && sheet.user_id === actor.user_id;
}

export function saveDraft(
  form: RegistrationForm,
  actor: FormActor,
  raw: unknown,
  existing: AnswerSheet | null,
): DraftSheet {
  requireEvent(form, actor);
  const input = parseInput(RegistrationDraftInput, raw, "请检查报名草稿的题号和答题格式");
  requireVersion(form.version, input.version);
  if (
    existing?.status === "submitted" &&
    existing.form.version === form.version &&
    belongsTo(existing, actor)
  ) {
    throw new AppError("conflict", "已经提交过这一版报名表，请查看已提交的答案");
  }
  const answers = validateAnswers(form, input.answers, "draft");
  return { form: structuredClone(form), user_id: actor.user_id, status: "draft", answers };
}

function sameSubmission(sheet: SubmittedSheet, input: RegistrationSubmitInput) {
  try {
    const normalized = validateAnswers(sheet.form, input.answers, "submit");
    return isDeepStrictEqual(normalized, sheet.answers);
  } catch (error) {
    // 已成功的提交必然通过原版校验。用同一提交号重发无效答案，仍是内容冲突。
    if (error instanceof AppError && error.code === "validation_failed") return false;
    throw error;
  }
}

function replay(sheet: SubmittedSheet, input: RegistrationSubmitInput) {
  if (sheet.form.version !== input.version) {
    throw new AppError("conflict", "该提交号已用于其他版本，请重新打开报名表");
  }
  if (!sameSubmission(sheet, input)) {
    throw new AppError("conflict", "该提交号已提交过不同的答案，请核对原答卷");
  }
  return { sheet: structuredClone(sheet), replayed: true };
}

function requireConfirmation(
  form: RegistrationForm,
  actor: FormActor,
  answers: RegistrationSubmitInput["answers"],
  prefill: FormPrefill | null,
) {
  const suggestions = readPrefill(form, actor, prefill);
  const usesPrefill = answers.some((answer) =>
    suggestions.some(
      (p) => p.question_id === answer.question_id && isDeepStrictEqual(p.value, answer.value),
    ),
  );
  if (usesPrefill)
    throw new AppError("validation_failed", "请确认沿用的名单预填内容，或修改后再提交");
}

export function submitForm(
  form: RegistrationForm,
  actor: FormActor,
  raw: unknown,
  context: SubmitContext,
): { sheet: SubmittedSheet; replayed: boolean } {
  requireEvent(form, actor);
  const input = parseInput(RegistrationSubmitInput, raw, "请检查提交号、版本与报名答案");
  const mine = context.existing.filter((sheet) => belongsTo(sheet, actor));
  const retry = mine.find((sheet) => sheet.submission_id === input.submission_id);
  if (retry) return replay(retry, input);
  requireVersion(form.version, input.version);
  const previous = mine.find((sheet) => sheet.form.version === input.version);
  if (input.correction_of) {
    if (!context.mayCorrect)
      throw new AppError("forbidden", "当前报名状态不允许补正答卷，请刷新查看");
    if (previous?.submission_id !== input.correction_of)
      throw new AppError("conflict", "原答卷已变化，请重新读取后再补正");
  } else if (previous) {
    throw new AppError("conflict", "这一版报名表已提交，请查看原答卷");
  }
  const answers = validateAnswers(form, input.answers, "submit");
  if (!input.confirm_prefill) requireConfirmation(form, actor, answers, context.prefill);
  const sheet: SubmittedSheet = {
    form: structuredClone(form),
    user_id: actor.user_id,
    status: "submitted",
    submission_id: input.submission_id,
    answers,
  };
  return { sheet, replayed: false };
}

/** 对直通和普通报名只提供完成状态。null 仅表示已确认本场未配置表单。 */
export function answersComplete(
  form: RegistrationForm | null,
  actor: FormActor,
  sheet: AnswerSheet | null,
): boolean {
  if (form === null) return true;
  if (form.event_id !== actor.event_id) return false;
  const required = form.questions.filter((q) => q.active && q.required);
  if (!form.enabled || !required.length) return true;
  if (!sheet || sheet.status !== "submitted" || !belongsTo(sheet, actor)) return false;
  if (!sheet.form.enabled || sheet.form.version > form.version) return false;
  const stored = RegistrationSubmitInput.safeParse({
    submission_id: sheet.submission_id,
    version: sheet.form.version,
    answers: sheet.answers,
  });
  if (!stored.success) return false;
  const answered = new Map(stored.data.answers.map((a) => [a.question_id, a.value]));
  const previous = new Map(sheet.form.questions.map((q) => [q.id, q]));
  return required.every((question) => {
    const original = previous.get(question.id);
    const value = answered.get(question.id);
    return (
      original && sameQuestion(original, question) && value?.length && validValue(question, value)
    );
  });
}
