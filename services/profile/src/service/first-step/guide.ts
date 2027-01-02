import type { FirstStepGuidance, LensKind } from "@jiaoji/schema";
import type { FirstStepRecord } from "../../db";
import { metaOf } from "../../model";
import type { Draft } from "../types";

const invite = "先交一份简历、作品或本人提供的链接，也可以跳过，直接从小经历聊起。";
const quickFill = "一分钟快填可以先核对显示名、写一项能帮人的事，休闲活动也可以只填兴趣。";

const questions: Record<LensKind, string> = {
  hackathon: "可以聊聊做过的原型和这次愿意负责的部分。",
  academic: "可以聊聊最近研究的问题和自己做过的工作。",
  casual: "可以先说一个兴趣，或最近想和大家一起体验的小事。",
  pro: "可以聊聊做过的项目、擅长的工作和合作方式。",
};

export function guidance(
  step: FirstStepRecord | null,
  draft: Draft,
  returning: boolean,
  lens?: LensKind,
): FirstStepGuidance {
  const example = lens ? questions[lens] : "";
  const onlyRegistration = [...draft.rows.values()].every((row) => metaOf(row).registration);
  if (!step && onlyRegistration && !returning)
    return { next: "materials", prompt: invite + example };
  const hasEntry =
    (step?.madeId && draft.rows.has(step.madeId)) ||
    (step?.partId && draft.rows.has(step.partId)) ||
    (step?.offerId && draft.rows.has(step.offerId)) ||
    (step?.interestId && draft.rows.has(step.interestId));
  if (step && !hasEntry && !returning && onlyRegistration)
    return { next: "quick_fill", prompt: quickFill + example };
  const prompt = step?.materialIds.length
    ? "从本人所选资料中的一件作品或经历切入，问清负责的部分，再聊合作方式。结论请本人确认。"
    : "从本人讲过的一件小经历或兴趣切入，问清做过什么，再聊合作方式。不外搜，不猜测。";
  return { next: "interview", prompt: prompt + example };
}
