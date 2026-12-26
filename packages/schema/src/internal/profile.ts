/** 画像（profile）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { AiUse, Audience, Uuid } from "../common";
import { FactRole, FactStatus } from "../fact";
import { ProfileData } from "../profile-data";
import { method, query } from "./common";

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

/** 事实带着各自的可见范围和 AI 用途，读者能看什么由调用方经 policy 裁剪 */
export const PROFILE_INTERNAL = {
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
    z.object({ at: z.coerce.date().nullable(), public_page: z.boolean() }),
  ),
  /** 本人撤下发布；只给持有本人会话的一方调用 */
  unpublish: method(z.object({ user_id: Uuid }), z.object({})),
};
