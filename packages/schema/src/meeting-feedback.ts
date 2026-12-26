import { z } from "zod";
import { IsoDateTime } from "./common";

export const MeetingAnswer = z.enum(["unknown", "not_met", "not_helpful", "helpful"]);
export type MeetingAnswer = z.infer<typeof MeetingAnswer>;
export const MeetingFeedback = z.strictObject({ answer: MeetingAnswer });
export type MeetingFeedback = z.infer<typeof MeetingFeedback>;

export const ShareIntention = z.strictObject({ willingness: z.enum(["unknown", "yes", "no"]) });
export type ShareIntention = z.infer<typeof ShareIntention>;

/** 操作完成后才上报，发布时刻用于核对版本。不接收收件人、地址或浏览记录。 */
export const CompletedShareAction = z.strictObject({
  action: z.enum(["saved", "copied", "shared"]),
  published_at: IsoDateTime,
});
export type CompletedShareAction = z.infer<typeof CompletedShareAction>;

export const SharingFeedback = ShareIntention.extend({
  saved: z.boolean(),
  copied: z.boolean(),
  shared: z.boolean(),
});
export type SharingFeedback = z.infer<typeof SharingFeedback>;
