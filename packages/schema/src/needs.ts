/** “我需要”只在本场生效，与个人画像、对话里的临时找人条件分开。 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";
import { ResourceKind } from "./resources";

export const NeedVisibility = z.enum(["members", "recommendation_only"]);
export type NeedVisibility = z.infer<typeof NeedVisibility>;

const needText = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((text) => !text.includes("\0"));
const revision = z.int().positive();
const editable = {
  text: needText,
  category: ResourceKind.nullable().optional(),
  visibility: NeedVisibility.optional(),
  /** null 表示随活动结束；提前截止不能延长本场有效期。 */
  expires_at: IsoDateTime.nullable().optional(),
};

export const CreateEventNeed = z.strictObject({ request_id: Uuid, ...editable });
export type CreateEventNeed = z.infer<typeof CreateEventNeed>;
export const ChangeEventNeed = z
  .strictObject(editable)
  .partial()
  .extend({ version: revision })
  .refine((input) => Object.keys(input).some((key) => key !== "version"));
export type ChangeEventNeed = z.infer<typeof ChangeEventNeed>;
export const StopEventNeed = z.strictObject({ version: revision });
export type StopEventNeed = z.infer<typeof StopEventNeed>;

export const MemberNeed = z.strictObject({
  id: Uuid,
  version: revision,
  text: needText,
  category: ResourceKind.nullable(),
});
export type MemberNeed = z.infer<typeof MemberNeed>;
export const MemberNeeds = z.strictObject({ items: z.array(MemberNeed) });
export type MemberNeeds = z.infer<typeof MemberNeeds>;

export const EventNeed = MemberNeed.extend({
  visibility: NeedVisibility,
  status: z.enum(["active", "expired", "stopped"]),
  expires_at: IsoDateTime.nullable(),
});
export type EventNeed = z.infer<typeof EventNeed>;
export const OwnNeeds = z.strictObject({
  default_visibility: NeedVisibility,
  writable: z.boolean(),
  items: z.array(EventNeed),
});
export type OwnNeeds = z.infer<typeof OwnNeeds>;
