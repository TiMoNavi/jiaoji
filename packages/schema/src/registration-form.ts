/** 活动报名题和答卷仅供名单服务使用。身份、核验状态均由服务端取得。 */
import { z } from "zod";
import { Uuid } from "./common";

export const REGISTRATION_LIMITS = {
  questions: 30,
  label: 120,
  options: 20,
  optionLabel: 80,
  identifier: 64,
  shortText: 500,
} as const;

const limits = REGISTRATION_LIMITS;
const identifier = z
  .string()
  .max(limits.identifier)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
// PostgreSQL jsonb 拒绝空字符和孤立代理码。按 Unicode 码点检查，保留有效表情。
const textValue = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n\u2028\u2029\ud800-\udfff]*$/u)
    .refine((value) => !value.includes("\0"), "请去掉空字符");
const line = (max: number) => textValue(max).min(1);
const distinct = (ids: string[]) => new Set(ids).size === ids.length;
const option = z.strictObject({ id: identifier, label: line(limits.optionLabel) });
const options = z
  .array(option)
  .min(2)
  .max(limits.options)
  .refine((items) => distinct(items.map((item) => item.id)), "同一道题的选项编号不能重复")
  .refine((items) => distinct(items.map((item) => item.label)), "同一道题的选项文字不能重复");

const questionFields = {
  id: identifier,
  label: line(limits.label),
  required: z.boolean().default(false),
  active: z.boolean().default(true),
};

export const RegistrationQuestion = z.discriminatedUnion("kind", [
  z.strictObject({
    ...questionFields,
    kind: z.literal("short_text"),
    /** 主办方明确选择的名单建议字段，不包含凭据或原始材料。 */
    prefill_field: z.enum(["name", "role"]).optional(),
  }),
  z.strictObject({ ...questionFields, kind: z.literal("single_choice"), options }),
  z.strictObject({ ...questionFields, kind: z.literal("multiple_choice"), options }),
]);
export type RegistrationQuestion = z.infer<typeof RegistrationQuestion>;

const questions = z
  .array(RegistrationQuestion)
  .max(limits.questions)
  .refine((items) => distinct(items.map((item) => item.id)), "同一份报名表的题号不能重复");

export const RegistrationFormChange = z.strictObject({
  /** 当前版本，首次配置传 0。由服务端分配下一版。 */
  version: z.int32().nonnegative().lt(2147483647),
  enabled: z.boolean(),
  questions,
});
export type RegistrationFormChange = z.infer<typeof RegistrationFormChange>;

export const RegistrationForm = z.strictObject({
  event_id: Uuid,
  version: z.int32().positive(),
  enabled: z.boolean().default(false),
  questions: questions.default([]),
});
export type RegistrationForm = z.infer<typeof RegistrationForm>;

export const RegistrationAnswer = z.strictObject({
  question_id: identifier,
  value: z.union([
    textValue(limits.shortText),
    z.array(identifier).max(limits.options).refine(distinct, "请勿重复选择同一项"),
  ]),
});
export type RegistrationAnswer = z.infer<typeof RegistrationAnswer>;

export const RegistrationDraftInput = z.strictObject({
  version: z.int32().positive(),
  answers: z
    .array(RegistrationAnswer)
    .max(limits.questions)
    .refine((items) => distinct(items.map((item) => item.question_id)), "同一题只能回答一次"),
});
export type RegistrationDraftInput = z.infer<typeof RegistrationDraftInput>;

export const RegistrationSubmitInput = RegistrationDraftInput.extend({
  submission_id: Uuid.toLowerCase(),
  /** 补正时带上本人正在修改的旧提交号。重试仍沿用本次新提交号。 */
  correction_of: Uuid.toLowerCase().optional(),
  /** 仅当选择沿用名单建议时才需要确认。不会自动补入省略的答案。 */
  confirm_prefill: z.boolean().default(false),
});
export type RegistrationSubmitInput = z.infer<typeof RegistrationSubmitInput>;

export const RegistrationFormResult = z.strictObject({ form: RegistrationForm.nullable() });
export type RegistrationFormResult = z.infer<typeof RegistrationFormResult>;

export const RegistrationMine = z.discriminatedUnion("enabled", [
  z.strictObject({ enabled: z.literal(false), complete: z.literal(true) }),
  z.strictObject({
    enabled: z.literal(true),
    complete: z.boolean(),
    form: RegistrationForm,
    sheet: z
      .strictObject({
        status: z.enum(["draft", "submitted"]),
        answers: RegistrationDraftInput.shape.answers,
      })
      .nullable(),
    submitted_versions: z.array(RegistrationForm.shape.version),
    /** 仅上次未入场、可重新申请的本人能在当前版已交答卷上取得。 */
    correction_of: Uuid.optional(),
    prefill: RegistrationDraftInput.shape.answers,
  }),
]);
export type RegistrationMine = z.infer<typeof RegistrationMine>;

export const RegistrationSubmissions = RegistrationFormResult.extend({
  items: z.array(
    z.strictObject({
      user_id: Uuid,
      answers: RegistrationDraftInput.shape.answers,
    }),
  ),
});
export type RegistrationSubmissions = z.infer<typeof RegistrationSubmissions>;

export const RegistrationDraftResult = z.strictObject({ status: z.literal("draft") });
export type RegistrationDraftResult = z.infer<typeof RegistrationDraftResult>;

export const RegistrationSubmitResult = z.strictObject({ replayed: z.boolean() });
export type RegistrationSubmitResult = z.infer<typeof RegistrationSubmitResult>;
