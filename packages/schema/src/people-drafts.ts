import { z } from "zod";
import { Uuid } from "./common";
import { FactId } from "./ids";

/** 引用来自服务端复核。起草接口不接收自由传入的履历、联系方式或对话历史。 */
export const ApplicationSource = z.strictObject({
  event_id: Uuid,
  target_id: Uuid,
  recommendation_id: Uuid,
});
export const ApplicationDraftInput = ApplicationSource.extend({
  variant: z.int().min(0).max(100).optional(),
});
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
