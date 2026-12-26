import type { FirstStepGuidance } from "@jiaoji/schema";
import type { FirstStepRecord } from "../../db";
import type { Draft } from "../types";

const invite = "先交一份简历、作品或本人提供的链接，也可以跳过，直接从小经历聊起。";
const quickFill = "一分钟快填可以先核对显示名、写一项能帮人的事，休闲活动也可以只填兴趣。";

export function guidance(
  step: FirstStepRecord | null,
  draft: Draft,
  returning: boolean,
): FirstStepGuidance {
  if (!step && !draft.rows.size && !returning) return { next: "materials", prompt: invite };
  const hasEntry =
    (step?.offerId && draft.rows.has(step.offerId)) ||
    (step?.interestId && draft.rows.has(step.interestId));
  if (step && !hasEntry && !returning && !draft.rows.size)
    return { next: "quick_fill", prompt: quickFill };
  const prompt = step?.materialIds.length
    ? "从本人所选资料中的一件作品或经历切入，问清负责的部分，再聊合作方式。结论请本人确认。"
    : "从本人讲过的一件小经历或兴趣切入，问清做过什么，再聊合作方式。不外搜，不猜测。";
  return { next: "interview", prompt };
}
