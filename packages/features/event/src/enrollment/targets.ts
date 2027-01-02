import { REGISTRATION_LIMITS as limits, type RegistrationQuestion } from "@jiaoji/schema";

export const destinations = {
  organizer: "只给主办方",
  role: "身份",
  skills: "会什么",
  contact: "联系方式",
};

export type Destination = keyof typeof destinations;
export function destinationNote(question: RegistrationQuestion) {
  switch (question.target) {
    case "role":
      return "身份 · 主办方会看到，也会放进你的画像草稿";
    case "skills":
      return "会什么 · 主办方会看到，也会放进你的画像草稿";
    case "contact":
      return "只给本场主办方，不进画像和推荐。用途为“" + question.contact_purpose + "”。";
    default:
      return "只给这场的主办方，不进画像和推荐";
  }
}
export function retarget(
  question: RegistrationQuestion,
  target: Destination,
): RegistrationQuestion {
  const changed = { ...question, target, contact_purpose: target === "contact" ? "" : undefined };
  if (changed.kind === "short_text" && target !== "organizer")
    return { ...changed, prefill_field: undefined };
  return changed;
}

export function mappingProblem(question: RegistrationQuestion, seen: Set<string>) {
  const target = question.target ?? "organizer";
  if (target === "organizer") return "";
  if (question.kind === "short_text" && question.prefill_field) return "不能同时使用名单建议。";
  if (target === "contact") {
    if (question.kind !== "short_text") return "的联系方式请用短文本单独询问。";
    const purpose = question.contact_purpose?.trim() ?? "";
    if (!purpose || purpose.length > limits.contactPurpose || !/[^\s\p{C}\p{Z}]/u.test(purpose))
      return "请用 1–120 个字说明联系方式的用途。";
    return "";
  }
  if (target === "role" && question.kind === "multiple_choice") return "的身份只适合短文本或单选。";
  if (!question.active) return "";
  if (seen.has(target)) return "与前面的题目都对应“" + destinations[target] + "”，请仅启用一道。";
  seen.add(target);
  return "";
}
