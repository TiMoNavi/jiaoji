/** 答卷由名单服务保管。只有本人能带出明确映射的身份和技能。 */
import { z } from "zod";
import { InitialSetup } from "./initial-setup";
import { Uuid } from "./common";

export const REGISTRATION_LIMITS = {
  questions: 30,
  label: 120,
  options: 20,
  optionLabel: 80,
  identifier: 64,
  shortText: 500,
  contactPurpose: 120,
  profileRole: 120,
  profileSkill: 80,
  profileSkills: 20,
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
const visible = (value: string) => /[^\s\p{C}\p{Z}]/u.test(value);

function safeProfileText(value: string) {
  const clean = value.normalize("NFKC").replace(/[\p{C}\p{Z}]/gu, "");
  if (!clean || /@|(?:https?|tel|mailto):|www\.|CONTACT_[A-Z_]+/iu.test(clean)) return false;
  if (/(?:\d[.()_-]*){7}/u.test(clean)) return false;
  if (/(?:wx|vx)(?:[:._=-][\w-]+|(?=\w*\d)[\w-]{3,})/iu.test(clean)) return false;
  const account =
    /(?:微信号?|wechat|weixin|v信|qq号?|邮箱|手机号?|电话|联系方式)[:._=-]*[\w-]{3,}/iu;
  return !account.test(clean);
}

const profileLine = (max: number) =>
  line(max).refine(safeProfileText, "身份和技能里不能填联系方式");
export const RegistrationProfileFields = z.strictObject({
  role: profileLine(limits.profileRole).optional(),
  skills: z
    .array(profileLine(limits.profileSkill))
    .min(1)
    .max(limits.profileSkills)
    .refine(distinct, "技能不能重复")
    .optional(),
});
export type RegistrationProfileFields = z.infer<typeof RegistrationProfileFields>;

export const RegistrationReusable = z.strictObject({
  user_id: Uuid,
  current: RegistrationProfileFields,
  previous: RegistrationProfileFields,
});
export type RegistrationReusable = z.infer<typeof RegistrationReusable>;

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
  /** 旧版不带 target，等价于只给主办方。名单字段 prefill_field 不代表画像授权。 */
  target: z.enum(["organizer", "role", "skills", "contact"]).optional(),
  contact_purpose: line(limits.contactPurpose).refine(visible, "请写明联系方式的用途").optional(),
};

export const RegistrationQuestion = z
  .discriminatedUnion("kind", [
    z.strictObject({
      ...questionFields,
      kind: z.literal("short_text"),
      /** 主办方明确选择的名单建议字段，不包含凭据或原始材料。 */
      prefill_field: z.enum(["name", "role"]).optional(),
    }),
    z.strictObject({ ...questionFields, kind: z.literal("single_choice"), options }),
    z.strictObject({ ...questionFields, kind: z.literal("multiple_choice"), options }),
  ])
  .refine((question) => {
    const { kind, target, contact_purpose } = question;
    if (kind === "short_text" && question.prefill_field && target && target !== "organizer")
      return false;
    if (target === "contact") return kind === "short_text" && Boolean(contact_purpose);
    if (contact_purpose !== undefined) return false;
    if (target !== "role" && target !== "skills") return true;
    if (kind === "multiple_choice" && target === "role") return false;
    return kind === "short_text" || question.options.every((item) => safeProfileText(item.label));
  }, "请核对题型和用途，联系方式必须单独设为短答题并写明用途");
export type RegistrationQuestion = z.infer<typeof RegistrationQuestion>;

function uniqueProfileFields(items: RegistrationQuestion[]) {
  const mapped = items.flatMap(({ target, active }) =>
    active && (target === "role" || target === "skills") ? [target] : [],
  );
  return distinct(mapped);
}

const questions = z
  .array(RegistrationQuestion)
  .max(limits.questions)
  .refine((items) => distinct(items.map((item) => item.id)), "同一份报名表的题号不能重复")
  .refine(uniqueProfileFields, "身份和技能分别只能对应一道启用的题");

function declaredContact(question: RegistrationQuestion) {
  if (!question.active || question.target === "contact") return true;
  const label = question.label.normalize("NFKC").replace(/[\p{C}\p{Z}\p{P}]/gu, "");
  if (
    /联系方式|联[系络]电话|手机号码?|电话号码?|电子邮件|邮箱|微信号|微信ID|QQ号|email/iu.test(label)
  )
    return false;
  const name = label.replace(/^请?(?:留一下|留下|提供|填写|输入)?(?:你的|您的|常用|个人)?/u, "");
  return !/^(?:手机|电话|微信|QQ|WX|VX|WeChat|Phone|Tel)(?:号|账号|帐号|ID)?$/iu.test(name);
}

export const RegistrationFormChange = z.strictObject({
  initial_setup: InitialSetup.optional(),
  /** 当前版本，首次配置传 0。由服务端分配下一版。 */
  version: z.int32().nonnegative().lt(2147483647),
  enabled: z.boolean(),
  // 只在配置时检查问题文案，保留旧版答卷按原题只读的能力。
  questions: questions.refine(
    (items) => items.every(declaredContact),
    "请单独设置联系方式题并写明用途",
  ),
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
