import { z } from "zod";

/** 单选，不接收原话或他人身份。null 分别表示暂不回答和没有意见。 */
export const FeedbackOpinion = z.enum(["again", "okay", "improve"]);
export type FeedbackOpinion = z.infer<typeof FeedbackOpinion>;
export const FeedbackTopic = z.enum(["process", "venue", "people"]);
export type FeedbackTopic = z.infer<typeof FeedbackTopic>;

export const FeedbackInput = z.strictObject({
  version: z.number().int().min(0).max(2_147_483_647),
  opinion: FeedbackOpinion.nullable(),
  topic: FeedbackTopic.nullable(),
});
export type FeedbackInput = z.infer<typeof FeedbackInput>;

/** 只有本人能读。未开放、已关闭或尚未提交时不显示选择。 */
export const ActivityFeedback = FeedbackInput.extend({
  state: z.enum(["upcoming", "open", "closed"]),
});
export type ActivityFeedback = z.infer<typeof ActivityFeedback>;
