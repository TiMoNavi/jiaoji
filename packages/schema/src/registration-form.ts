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
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n\u2028\u2029]+$/);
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
  z.strictObject({ ...questionFields, kind: z.literal("short_text") }),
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
  version: z.int().nonnegative(),
  enabled: z.boolean(),
  questions,
});
export type RegistrationFormChange = z.infer<typeof RegistrationFormChange>;

export const RegistrationForm = z.strictObject({
  event_id: Uuid,
  version: z.int().positive(),
  enabled: z.boolean().default(false),
  questions: questions.default([]),
});
export type RegistrationForm = z.infer<typeof RegistrationForm>;

export const RegistrationAnswer = z.strictObject({
  question_id: identifier,
  value: z.union([
    z
      .string()
      .trim()
      .max(limits.shortText)
      .regex(/^[^\r\n\u2028\u2029]*$/),
    z.array(identifier).max(limits.options).refine(distinct, "请勿重复选择同一项"),
  ]),
});
export type RegistrationAnswer = z.infer<typeof RegistrationAnswer>;

export const RegistrationDraftInput = z.strictObject({
  version: z.int().positive(),
  answers: z
    .array(RegistrationAnswer)
    .max(limits.questions)
    .refine((items) => distinct(items.map((item) => item.question_id)), "同一题只能回答一次"),
});
export type RegistrationDraftInput = z.infer<typeof RegistrationDraftInput>;

export const RegistrationSubmitInput = RegistrationDraftInput.extend({
  submission_id: Uuid.toLowerCase(),
  /** 仅当选择沿用名单建议时才需要确认。不会自动补入省略的答案。 */
  confirm_prefill: z.boolean().default(false),
});
export type RegistrationSubmitInput = z.infer<typeof RegistrationSubmitInput>;
