import { z } from "zod";
import { Uuid } from "./common";
import { FactId } from "./ids";

/** 引用来自服务端复核。起草接口不接收自由传入的履历、联系方式或对话历史。 */
const source = z.strictObject({
  event_id: Uuid,
  target_id: Uuid,
  recommendation_id: Uuid.optional(),
  // 从可见的个人主页发起，不把普通推荐漏传的编号当成主页入口。
  origin: z.literal("profile").optional(),
});
export const ApplicationSource = source.refine(
  (input) => (input.origin === "profile") !== Boolean(input.recommendation_id),
);
export type ApplicationSource = z.infer<typeof ApplicationSource>;
const Revision = z.string().min(1).max(256);
/** 编号只在同一版候选中有效，不携带原话、活动名或账号。 */
export const ApplicationTopicId = z.string().regex(/^t_[A-Za-z0-9_-]{1,64}$/);
export type ApplicationTopicId = z.infer<typeof ApplicationTopicId>;
export const ApplicationTopic = z.strictObject({
  id: ApplicationTopicId,
  label: z.string().trim().min(1).max(120),
  // 双方允许引用的对应原话。若有一方提出需要，指出该句属于谁。
  mine: z.string().trim().min(1).max(500),
  theirs: z.string().trim().min(1).max(500),
  need_by: z.enum(["mine", "theirs"]).optional(),
});
export type ApplicationTopic = z.infer<typeof ApplicationTopic>;
export const ApplicationTopics = z
  .strictObject({
    revision: Revision,
    items: z.array(ApplicationTopic).min(1).max(3),
    automatic: ApplicationTopicId.nullable(),
  })
  .refine(({ items, automatic }) => {
    const ids = new Set(items.map((item) => item.id));
    const direct = items.filter((item) => item.need_by === "mine");
    return (
      ids.size === items.length &&
      items.filter((item) => item.need_by === undefined).length === 1 &&
      (direct.length ? direct.some((item) => item.id === automatic) : automatic === null)
    );
  });
export type ApplicationTopics = z.infer<typeof ApplicationTopics>;
export const ApplicationDraftInput = ApplicationSource.safeExtend({
  variant: z.int().min(0).max(100).optional(),
  topic: ApplicationTopicId.optional(),
  revision: Revision.optional(),
}).refine((input) => Boolean(input.topic) === Boolean(input.revision));
export type ApplicationDraftInput = z.infer<typeof ApplicationDraftInput>;

function singleLine(length: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(length * 2)
    .refine((s) => !/[\r\n]/u.test(s) && Array.from(s).length <= length);
}

export const ApplicationDraft = z.strictObject({
  message: singleLine(80),
  mine: z.string().trim().min(1).max(500),
  theirs: z.string().trim().min(1).max(500),
  need: z.string().trim().min(1).max(500).optional(),
});
export type ApplicationDraft = z.infer<typeof ApplicationDraft>;

export const StorySummary = singleLine(20);
export const ConfirmedSummary = z.strictObject({
  fact_id: FactId,
  rev: z.int().positive(),
  text: StorySummary,
});
export type ConfirmedSummary = z.infer<typeof ConfirmedSummary>;

export const StoryDraftInput = z.strictObject({
  // 浏览器打开这份预览时的账号，仅用于提交前核对。
  owner_id: Uuid.optional(),
  draft_version: z.int().nonnegative(),
  event_id: Uuid.optional(),
  fact_ids: z
    .array(FactId)
    .min(1)
    .max(24)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type StoryDraftInput = z.infer<typeof StoryDraftInput>;
export const StoryDrafts = z.strictObject({
  draft_version: z.int().nonnegative(),
  items: z.array(ConfirmedSummary).max(24),
});
export type StoryDrafts = z.infer<typeof StoryDrafts>;

export const applicationDraftPath = "/conversations/drafts/application";
export const applicationTopicsPath = applicationDraftPath + "/topics";
export const storyDraftPath = "/conversations/drafts/stories";

/** 限额与补句状态由联系服务提供，界面不猜测原申请有无留言。 */
export const ApplicationReceipt = z
  .object({
    id: Uuid,
    status: z.enum(["pending", "sent", "accepted", "incoming"]),
    already_sent: z.boolean(),
  })
  .refine((row) => row.status !== "incoming" || row.already_sent);
export type ApplicationReceipt = z.infer<typeof ApplicationReceipt>;
export const DEFAULT_PENDING_LIMIT = 20;
export const DEFAULT_DAILY_REQUEST_LIMIT = 20;
