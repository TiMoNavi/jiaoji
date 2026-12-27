/** 画像（profile）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { AiUse, Audience, Uuid } from "../common";
import { FactRole, FactStatus } from "../fact";
import { FactId } from "../ids";
import { ResourceKind } from "../resources";
import { ProfileData } from "../profile-data";
import { method, query } from "./common";
import { ConsentRevision } from "./identity";

const PublishedFact = z.object({
  id: z.string(),
  role: FactRole,
  block: z.string(),
  text: z.string(),
  data: z.unknown(),
  policy: z.object({
    audience: Audience,
    aiUse: z.array(AiUse),
    eventId: z.string().nullable(),
    status: FactStatus,
  }),
});

const evidenceFact = z.strictObject({
  id: FactId,
  role: FactRole.exclude(["seek"]),
  block: z
    .string()
    .min(1)
    .max(40)
    .refine((block) => block !== "contact" && block !== "seeking"),
  text: z.string().min(1).max(500),
  category: ResourceKind.optional(),
});

function validCategory(item: z.infer<typeof evidenceFact>) {
  return item.category === undefined || item.role === "offer";
}

export const ProfileCandidate = z.strictObject({
  user_id: Uuid,
  pub_no: z.int().positive(),
  /** 仅用于复验同一次推荐授权，不交付给读者或模型。 */
  consent_revision: ConsentRevision.optional(),
  /** 只给离线排序，不得进入模型输入、用户响应、通知或日志。 */
  rank: z.array(evidenceFact.refine(validCategory)).max(500),
  /** 可供本场这位读者看到并用于推荐理由的证据。 */
  cite: z
    .array(
      evidenceFact
        .extend({ tags: z.array(z.string().min(1).max(24)).max(12).optional() })
        .refine(validCategory),
    )
    .max(500),
});
export type ProfileCandidate = z.infer<typeof ProfileCandidate>;

const eventReader = z.strictObject({ event_id: Uuid, viewer_id: Uuid });
export const ProfileMatchEvidence = z.strictObject({
  viewer_published: z.boolean(),
  /** 读者关闭被推荐时，仍凭自己的当前发布号找人。 */
  viewer_pub_no: z.int().positive().optional(),
  viewer_consented: z.boolean(),
  people: z.array(ProfileCandidate).max(5000),
});
export type ProfileMatchEvidence = z.infer<typeof ProfileMatchEvidence>;

/** 只有当前在场且已发布的读者可读取推荐证据。撤回推荐授权不等于撤回发布。 */
export const PROFILE_INTERNAL = {
  /** 活动首页只按本人标识读进度，不携带画像正文或授权设置。 */
  home: query(
    z.strictObject({ user_id: Uuid }),
    z.strictObject({ state: z.enum(["empty", "draft", "published"]) }),
  ),
  /** 仅限对话服务核对本人的访谈选材，不返回标题、网址或正文。 */
  interviewSelection: query(
    z.strictObject({ user_id: Uuid }),
    z.strictObject({ material_ids: z.array(Uuid).max(12) }),
  ),
  matchEvidence: query(
    eventReader.extend({ ids: z.array(Uuid).max(5000) }),
    ProfileMatchEvidence,
    15_000,
  ),
  matchPage: query(
    eventReader.extend({ user_id: Uuid, pub_no: z.int().positive() }),
    z.strictObject({ page: ProfileData.nullable() }),
  ),
  /** 旧调用方过渡期读取，仅提供冻结事实，切换到受限请求后移除。 */
  publishedFacts: query(
    z.object({ ids: z.array(Uuid) }),
    z.object({ people: z.array(z.object({ user_id: Uuid, facts: z.array(PublishedFact) })) }),
    15_000,
  ),
  publishedPage: query(z.object({ user_id: Uuid }), z.object({ page: ProfileData.nullable() })),
  /** 只统计当前仍在发布的版本。场外名单只使用 public_ids。 */
  publishedUserIds: query(
    z.object({ ids: z.array(Uuid) }),
    z.object({ ids: z.array(Uuid), public_ids: z.array(Uuid) }),
  ),
  publishedAt: query(
    z.object({ user_id: Uuid }),
    z.object({
      at: z.coerce.date().nullable(),
      public_page: z.boolean(),
      custom_avatar: z.boolean().optional(),
    }),
  ),
  /** 本人撤下发布；只给持有本人会话的一方调用 */
  unpublish: method(z.object({ user_id: Uuid }), z.object({})),
};
