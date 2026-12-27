import { z } from "zod";
import { Uuid } from "./common";
import { SourceRef } from "./fact";
import { FactId } from "./ids";
import { DisplayNameInput } from "./me";
import { RegistrationProfileFields } from "./registration-form";
import { ResourceKind } from "./resources";

const text = (length: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(length)
    .refine((value) => !value.includes("\0"));
const materials = z
  .array(Uuid)
  .max(12)
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length);
const offer = z.strictObject({ text: text(80), category: ResourceKind.optional() });

/** 只涉及本人画像。空数组表示本人选了略过资料，未传则沿用先前选择。 */
export const SaveProfileFirstStep = z
  .strictObject({
    draft_version: z.int().nonnegative(),
    material_ids: materials.optional(),
    display_name: DisplayNameInput.shape.display_name
      .refine((value) => !value.includes("\0"))
      .optional(),
    made: text(300).nullable().optional(),
    part: text(300).nullable().optional(),
    offer: offer.nullable().optional(),
    interest: text(40).nullable().optional(),
    /** 仅用于本人首次手写封面，已有封面由本人在核对时修改。 */
    headline: text(160).optional(),
  })
  .refine((input) => Object.keys(input).some((key) => key !== "draft_version"));
export type SaveProfileFirstStep = z.infer<typeof SaveProfileFirstStep>;

export const FirstStepGuidance = z.strictObject({
  next: z.enum(["materials", "quick_fill", "interview"]),
  prompt: z.string().min(1),
});
export type FirstStepGuidance = z.infer<typeof FirstStepGuidance>;

const evidence = z.strictObject({
  id: FactId,
  origin: z.enum(["user", "said", "material", "inferred", "picked"]),
  source: SourceRef,
  quote: z.string().optional(),
  edited: z.boolean(),
  registration: z.enum(["role", "skills"]).optional(),
  confirmed: z.boolean(),
});
const entry = z.strictObject({ id: FactId, text: z.string(), confirmed: z.boolean() });
const material = z.strictObject({
  id: Uuid,
  kind: z.enum(["file", "link"]),
  status: z.string(),
  title: z.string().optional(),
});
/** 仅供已登录的本人续写和核对出处。其他人走经受众裁剪的发布页。 */
export const ProfileFirstStep = FirstStepGuidance.extend({
  draft_version: z.int().nonnegative(),
  state: z.enum(["empty", "draft", "published"]),
  display_name: z.string(),
  material_ids: materials.nullable(),
  materials: z.array(material),
  materials_unavailable: z.boolean(),
  made: entry.nullable().optional(),
  part: entry.nullable().optional(),
  offer: entry.extend({ category: ResourceKind.optional() }).nullable(),
  interest: entry.nullable(),
  evidence: z.array(evidence),
});
export type ProfileFirstStep = z.infer<typeof ProfileFirstStep>;

/** 仅由本人把报名时已标记的两类内容带进自己的草稿。 */
export const SaveProfileRegistration = z.strictObject({
  user_id: Uuid,
  draft_version: z.int().nonnegative(),
  answers: RegistrationProfileFields.refine((row) => !!row.role || !!row.skills?.length),
});
export type SaveProfileRegistration = z.infer<typeof SaveProfileRegistration>;
