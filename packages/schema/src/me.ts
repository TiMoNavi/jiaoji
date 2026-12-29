/**
 * 个人主页：账号信息、联系方式、已发布的画像。见 apps/api/src/me。
 *
 * 联系方式永远不进模型（D23）：这些接口没有对应的 AI 工具，推荐链路不读 contact_channels。
 */
import { z } from "zod";
import { ContactAudience, IsoDateTime, Uuid } from "./common";
import { Handle } from "./ids";
import { CONTACT_METHODS } from "./contact-methods";
import { ConfirmedSummary } from "./people-drafts";

/** 注册时展示并记录的默认协议版本。 */
export const REGISTRATION_VERSIONS = {
  terms: "terms-2026-12-27-test-1",
  privacy: "privacy-2026-12-27-test-1",
} as const;

/** 未传或未明确选择时，本次发布只向同场成员开放。 */
export const PublishProfileInput = z
  .object({
    // 老客户端可以缺省。传入时只核对当前登录账号，不能指定发布到谁名下。
    owner_id: Uuid.optional(),
    public_page: z.boolean().default(false),
    request_id: Uuid.optional(),
    draft_version: z.int().nonnegative().optional(),
    confirmed_summaries: z.array(ConfirmedSummary).max(500).optional(),
  })
  .refine(
    ({ draft_version, confirmed_summaries: items }) =>
      !items?.length ||
      (draft_version !== undefined && new Set(items.map((s) => s.fact_id)).size === items.length),
    { message: "请在同一版草稿上逐项确认经历短句" },
  );

/** 昵称 */
export const DisplayNameInput = z.object({ display_name: z.string().trim().min(1).max(16) });

export const CONTACT_TEXT_KINDS = CONTACT_METHODS.filter((row) => row.format === "text");
export const CONTACT_KINDS = CONTACT_TEXT_KINDS.map((row) => row.kind);
export const ContactKind = z.enum(CONTACT_KINDS);
export type ContactKind = z.infer<typeof ContactKind>;
export const MAX_CONTACTS = 6;

/** 按类型检查联系方式的格式。通过返回 null，否则返回给用户看的提示 */
export function checkContactValue(kind: ContactKind, value: string): string | null {
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : "邮箱格式不对";
  if (kind === "phone") return /^\+?\d[\d -]{4,18}\d$/.test(value) ? null : "手机号格式不对";
  return /^[A-Za-z][\w-]{5,19}$/.test(value)
    ? null
    : "微信号是 6 到 20 位，字母开头，可以有数字、下划线和减号";
}

export const ContactInput = z.object({
  kind: ContactKind,
  value: z.string().trim().min(3).max(80),
  /** 备注，例如“工作微信” */
  label: z.string().trim().max(20).default(""),
  /** 谁看得到：public 所有人；event 同一场活动的人；connected 互相建立联系后；owner 只有我 */
  audience: ContactAudience,
});
export type ContactInput = z.infer<typeof ContactInput>;

export const ContactChannel = ContactInput.extend({ id: Uuid });
export type ContactChannel = z.infer<typeof ContactChannel>;

/** 个人主页顶部：账号信息 */
export const MyHome = z.object({
  id: Uuid,
  handle: Handle.nullable(),
  display_name: z.string(),
  created_at: IsoDateTime,
  /** 已绑定的登录方式，只有种类，没有账号原值 */
  providers: z.array(z.string()),
  has_avatar: z.boolean(),
  /** 头像更新时间（毫秒），拼在地址后面换掉浏览器缓存 */
  avatar_version: z.number().nullable(),
  public_page: z.boolean(),
  /** 已公开的主页地址：/p/{handle} */
  share_path: z.string().nullable(),
  profile_published_at: IsoDateTime.nullable(),
});
export type MyHome = z.infer<typeof MyHome>;

/** 别人打开 /p/{handle} 看到的 */
export const PublicProfile = z.object({
  handle: Handle,
  display_name: z.string(),
  has_avatar: z.boolean(),
  avatar_version: z.number().nullable(),
  published_at: IsoDateTime.nullable(),
  public_page: z.boolean(),
  /** 这位访问者看得到的联系方式 */
  contacts: z.array(z.object({ kind: ContactKind, label: z.string(), value: z.string() })),
  is_owner: z.boolean(),
});
export type PublicProfile = z.infer<typeof PublicProfile>;
