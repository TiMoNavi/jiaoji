/** 账号（identity）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { method } from "./common";

export const InternalUserCard = z.object({
  id: Uuid,
  displayName: z.string(),
  handle: z.string().nullable(),
  ageBand: z.string(),
  status: z.string(),
  avatarUpdatedAt: z.coerce.date().nullable(),
});

export const InternalAccount = z.object({
  id: Uuid,
  displayName: z.string(),
  handle: z.string().nullable(),
  ageBand: z.string(),
  status: z.string(),
  createdAt: z.coerce.date(),
  providers: z.array(z.string()),
  avatarUpdatedAt: z.coerce.date().nullable(),
});

export const IDENTITY_INTERNAL = {
  /** 按请求带来的 Cookie 认人 */
  authenticate: method(z.object({ cookie: z.string() }), z.object({ user_id: Uuid.nullable() })),
  cards: method(z.object({ ids: z.array(Uuid) }), z.object({ cards: z.array(InternalUserCard) })),
  isDeleting: method(z.object({ user_id: Uuid }), z.object({ deleting: z.boolean() })),
  byHandle: method(
    z.object({ handle: z.string() }),
    z.object({ card: InternalUserCard.nullable() }),
  ),
  /** “允许用于推荐”默认开启：从没记录过才记一条同意，重复调用无副作用 */
  defaultMatchConsent: method(z.object({ user_id: Uuid, at: z.coerce.date() }), z.object({})),
  /** 这批人里没关闭“允许用于推荐”的 */
  matchConsented: method(z.object({ ids: z.array(Uuid) }), z.object({ ids: z.array(Uuid) })),
  /** 本人的账号资料（个人主页用） */
  account: method(z.object({ user_id: Uuid }), z.object({ account: InternalAccount.nullable() })),
  rename: method(z.object({ user_id: Uuid, display_name: z.string() }), z.object({})),
  avatar: method(
    z.object({ user_id: Uuid }),
    z.object({
      avatar: z
        .object({ content_type: z.string(), base64: z.string(), updated_at: z.coerce.date() })
        .nullable(),
    }),
  ),
  saveAvatar: method(
    z.object({
      user_id: Uuid,
      content_type: z.string(),
      base64: z.string(),
      updated_at: z.coerce.date(),
    }),
    z.object({}),
  ),
  removeAvatar: method(z.object({ user_id: Uuid }), z.object({})),
};
