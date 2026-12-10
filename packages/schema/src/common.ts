/**
 * 基础枚举与通用小结构。见 docs/design/08-data-model.md 第 1 节、07 第 1 节。
 */
import { z } from "zod";

/** 受众：人能看到。严格递增：public ⊂ members ⊂ event ⊂ connected ⊂ owner */
export const AUDIENCES = ["public", "members", "event", "connected", "owner"] as const;
export const Audience = z.enum(AUDIENCES).meta({
  id: "Audience",
  description: "谁能在页面上看到这条内容。public ⊂ members ⊂ event ⊂ connected ⊂ owner",
});
export type Audience = z.infer<typeof Audience>;

/** 受众的大小顺序：数字越大越私密 */
export const AUDIENCE_RANK: Record<Audience, number> = {
  public: 0,
  members: 1,
  event: 2,
  connected: 3,
  owner: 4,
};

/** 联系方式专用的四级可见范围（07 第 3.2 节），没有 members */
export const CONTACT_AUDIENCES = ["public", "event", "connected", "owner"] as const;
export const ContactAudience = z.enum(CONTACT_AUDIENCES).meta({ id: "ContactAudience" });
export type ContactAudience = z.infer<typeof ContactAudience>;

/** AI 用途：AI 能用。与受众是两条独立的轴 */
export const AI_USES = ["build", "match_rank", "match_cite"] as const;
export const AiUse = z.enum(AI_USES).meta({
  id: "AiUse",
  description:
    "build：本人的画像助手可读；match_rank：推荐可用来判断谁该见谁但不展示；match_cite：推荐理由可引用（仍需满足受众）",
});
export type AiUse = z.infer<typeof AiUse>;

/** 访问者的五种身份（07 第 1 节） */
export const VIEWER_KINDS = ["anyone", "member", "event", "connected", "owner"] as const;
export const ViewerKind = z.enum(VIEWER_KINDS).meta({ id: "ViewerKind" });
export type ViewerKind = z.infer<typeof ViewerKind>;

/** 年龄段（D5）：只存年龄段，不存出生年份 */
export const AgeBand = z.enum(["under14", "14to17", "adult", "unknown"]).meta({ id: "AgeBand" });
export type AgeBand = z.infer<typeof AgeBand>;

/** 活动类型（11 第 2 节） */
export const EventKind = z
  .enum(["hackathon", "academic", "casual", "forum", "custom"])
  .meta({ id: "EventKind" });
export type EventKind = z.infer<typeof EventKind>;

/** 镜头：决定访谈问什么、默认模板和覆盖清单（02 第 3 节） */
export const LensKind = z.enum(["pro", "hackathon", "academic", "casual"]).meta({ id: "LensKind" });
export type LensKind = z.infer<typeof LensKind>;

/** 画像模板（06 第 4 节） */
export const TemplateId = z
  .enum(["manual", "card", "bento", "academic", "editorial", "resume"])
  .meta({ id: "TemplateId" });
export type TemplateId = z.infer<typeof TemplateId>;

/** 模块（工作台插件 / 对话所属） */
export const ModuleId = z.enum(["profile", "event", "people"]).meta({ id: "ModuleId" });
export type ModuleId = z.infer<typeof ModuleId>;

export const Uuid = z.uuid();
export const IsoDateTime = z.iso.datetime({ offset: true });
export const HttpUrl = z.url({ protocol: /^https?$/ });

/** 草稿版式的作用域：'global' 或活动覆盖层 'event:<uuid>' */
export const LayoutScope = z
  .union([z.literal("global"), z.string().regex(/^event:[0-9a-f-]{36}$/)])
  .meta({ id: "LayoutScope", description: "'global' 或活动覆盖层 'event:<event_id>'" });
export type LayoutScope = z.infer<typeof LayoutScope>;

/**
 * 图片引用。正式数据只用 mediaId（指向私有存储中的 media），
 * src 仅用于模拟数据、外部预览图转存前的占位。公开页面永远不直接引用第三方图片地址（03 第 4.2 节）。
 */
export const ImageRef = z
  .object({
    mediaId: Uuid.optional(),
    src: z.string().optional(),
    alt: z.string().max(200).default(""),
    /** CSS object-position，例如 "50% 35%" */
    position: z.string().max(40).optional(),
    fit: z.enum(["cover", "contain"]).optional(),
  })
  .refine((v) => v.mediaId !== undefined || v.src !== undefined, {
    message: "图片需要 mediaId 或 src",
  })
  .meta({ id: "ImageRef" });
export type ImageRef = z.infer<typeof ImageRef>;
