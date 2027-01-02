import { z } from "zod";
import { Uuid } from "./common";
import { Handle } from "./ids";
import { CONTACT_METHODS } from "./contact-methods";
import { ContactKind, MAX_CONTACTS } from "./me";

/** 旧图受众为空，只有本人明确选择后才变更。二维码没有公开给匿名访客的选项。 */
export const CONTACT_CODE_KINDS = CONTACT_METHODS.filter((row) => row.format === "qr");
export const ContactCodeKind = z.enum(CONTACT_CODE_KINDS.map((row) => row.kind));
export type ContactCodeKind = z.infer<typeof ContactCodeKind>;
export const ContactCodeAudience = z.enum(["owner", "connected", "event"]);
export type ContactCodeAudience = z.infer<typeof ContactCodeAudience>;
const Revision = z.string().min(1).max(256);
export const ContactCodeSetting = z.strictObject({
  kind: ContactCodeKind,
  audience: ContactCodeAudience,
  legacy: z.boolean(),
  revision: Revision,
});
export type ContactCodeSetting = z.infer<typeof ContactCodeSetting>;
export const ContactCodeSettings = z.strictObject({
  user_id: Uuid,
  items: z
    .array(ContactCodeSetting)
    .max(CONTACT_CODE_KINDS.length)
    .refine((items) => new Set(items.map((item) => item.kind)).size === items.length),
});
export type ContactCodeSettings = z.infer<typeof ContactCodeSettings>;
export const ContactCodeChange = z.strictObject({
  expected_user_id: Uuid,
  audience: ContactCodeAudience,
  revision: Revision,
});

/** 未获授权时只有种类，连自定义标签和图片编号也不能下发。 */
export const ContactImageTicket = z.string().regex(/^[A-Za-z0-9._-]{16,512}$/);
export const ContactSectionItem = z.union([
  z.strictObject({ kind: z.union([ContactKind, ContactCodeKind]) }),
  z.strictObject({ kind: ContactKind, label: z.string(), value: z.string().min(1) }),
  z.strictObject({ kind: ContactCodeKind, ticket: ContactImageTicket }),
]);
export type ContactSectionItem = z.infer<typeof ContactSectionItem>;
export const ContactReader = z
  .strictObject({
    viewer_id: Uuid.nullable(),
    owner_id: Uuid,
    // 仅由页面服务在核对发布范围和归属后传入。不同发布版或主页入口不共用图片凭据。
    pub_no: z.int().positive(),
    handle: Handle.optional(),
    event_id: Uuid.optional(),
  })
  .refine((input) => Boolean(input.handle || input.event_id));
export const ContactImageRequest = ContactReader.safeExtend({
  viewer_id: Uuid,
  kind: ContactCodeKind,
  ticket: ContactImageTicket,
});
export const ContactSection = z.strictObject({
  state: z.enum(["guest", "different", "available", "outgoing", "incoming", "friend", "self"]),
  viewer_id: Uuid.optional(),
  peer_id: Uuid.optional(),
  grant_id: Uuid.optional(),
  event_id: Uuid.optional(),
  supplemented: z.boolean().optional(),
  items: z.array(ContactSectionItem).max(MAX_CONTACTS + CONTACT_CODE_KINDS.length),
});
export type ContactSection = z.infer<typeof ContactSection>;
export const ProfileContactSection = ContactSection.extend({
  pub_no: z.int().positive(),
}).superRefine((panel, ctx) => {
  const active = ["available", "incoming", "outgoing"].includes(panel.state);
  const grant = ["friend", "incoming", "outgoing"].includes(panel.state);
  if (
    (panel.state !== "guest" && !panel.viewer_id) ||
    (active && !panel.event_id) ||
    (grant && !panel.grant_id) ||
    ((active || grant) && (!panel.viewer_id || !panel.peer_id)) ||
    (panel.state === "guest" &&
      (panel.viewer_id ||
        panel.peer_id ||
        panel.event_id ||
        panel.grant_id ||
        panel.items.some((item) => "value" in item || "ticket" in item)))
  ) {
    ctx.addIssue({ code: "custom", message: "联系方式有变化，请重新打开主页。" });
  }
});
export type ProfileContactSection = z.infer<typeof ProfileContactSection>;
