/** 推荐来源只能在具名的内部调用上传递，不属于浏览器输入。 */
import { z } from "zod";
import { Uuid } from "../common";
import { method } from "./common";
const id = Uuid.transform((value) => value.toLowerCase());
export const IntroductionRequest = z.strictObject({
  target_id: id,
  event_id: id.optional(),
  recommendation_id: id.nullish(),
  request_id: id.optional(),
  message: z.string().trim().max(500).default(""),
});
export type IntroductionRequest = z.infer<typeof IntroductionRequest>;
export const RecommendationRef = z.strictObject({
  user_id: Uuid,
  event_id: Uuid,
  target_id: Uuid,
  recommendation_id: Uuid,
});
export const RecommendationProof = RecommendationRef.extend({
  requester_admission_id: Uuid,
  target_admission_id: Uuid,
});
export type RecommendationProof = z.infer<typeof RecommendationProof>;
export const CONTACT_SUBMISSION = {
  submitIntroduction: method(
    z.strictObject({
      user_id: Uuid,
      input: IntroductionRequest,
      proof: RecommendationProof.nullable(),
    }),
    z.strictObject({ id: Uuid, status: z.string(), already_sent: z.boolean() }),
    15000,
  ),
};
