/** 账号（identity）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { method, query } from "./common";

export const InternalUserCard = z.object({
  id: Uuid,
  displayName: z.string(),
  handle: z.string().nullable(),
  status: z.string(),
  avatarUpdatedAt: z.coerce.date().nullable(),
});

export const InternalAccount = z.object({
  id: Uuid,
  displayName: z.string(),
  handle: z.string().nullable(),
  status: z.string(),
  createdAt: z.coerce.date(),
  providers: z.array(z.string()),
  avatarUpdatedAt: z.coerce.date().nullable(),
});

/** 同一用户每次新授权的内部标记，不含可直接读取的授权时间或协议原文。 */
export const ConsentRevision = z.string().regex(/^[0-9a-f]{64}$/);

export const IDENTITY_INTERNAL = {
  /** 按请求带来的 Cookie 认人 */
  authenticate: query(z.object({ cookie: z.string() }), z.object({ user_id: Uuid.nullable() })),
  cards: query(z.object({ ids: z.array(Uuid) }), z.object({ cards: z.array(InternalUserCard) })),
  isDeleting: query(z.object({ user_id: Uuid }), z.object({ deleting: z.boolean() })),
  byHandle: query(
    z.object({ handle: z.string() }),
    z.object({ card: InternalUserCard.nullable() }),
  ),
  /** “允许用于推荐”默认开启：从没记录过才记一条同意，重复调用无副作用 */
  defaultMatchConsent: method(z.object({ user_id: Uuid, at: z.coerce.date() }), z.object({})),
  /** 只返回当前有效授权。旧调用替身可不带修订表。 */
  matchConsented: query(
    z.object({ ids: z.array(Uuid) }),
    z.object({ ids: z.array(Uuid), revisions: z.record(Uuid, ConsentRevision).optional() }),
  ),
  /** 本人的账号资料（个人主页用） */
  account: query(z.object({ user_id: Uuid }), z.object({ account: InternalAccount.nullable() })),
  rename: method(z.object({ user_id: Uuid, display_name: z.string() }), z.object({})),
  avatar: query(
    z.object({ user_id: Uuid }),
    z.object({
      avatar: z
        .object({
          content_type: z.string(),
          base64: z.string(),
          updated_at: z.coerce.date(),
          material_id: Uuid.optional(),
        })
        .nullable(),
    }),
  ),
  saveAvatar: method(
    z.object({
      user_id: Uuid,
      content_type: z.string(),
      base64: z.string(),
      updated_at: z.coerce.date(),
      material_id: Uuid.optional(),
    }),
    z.object({}),
  ),
  /** 名单核验用：把手机号、邮箱换成和登录身份一致的摘要，格式不对的给 null */
  digest: query(
    z.object({ phones: z.array(z.string().max(40)), emails: z.array(z.string().max(200)) }),
    z.object({ phones: z.array(z.string().nullable()), emails: z.array(z.string().nullable()) }),
    15_000,
  ),
  /** 本人登录时验证过的手机号和邮箱（摘要） */
  verified: query(
    z.object({ user_id: Uuid }),
    z.object({ phones: z.array(z.string()), emails: z.array(z.string()) }),
  ),
  removeAvatar: method(z.object({ user_id: Uuid }), z.object({})),
};
