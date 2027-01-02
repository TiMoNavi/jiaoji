import {
  REGISTRATION_LIMITS as limits,
  RegistrationProfileFields,
  type RegistrationAnswer,
  type RegistrationQuestion,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";

function textOf(question: RegistrationQuestion, value: RegistrationAnswer["value"]) {
  if (question.kind === "short_text") {
    if (typeof value !== "string") return [];
    if (question.target === "role") return [value];
    return value
      .split(/[、,，]/u)
      .map((word) => word.trim())
      .filter(Boolean);
  }
  const selected = new Set(Array.isArray(value) ? value : [value]);
  // 选项编号只在本场本版有效。始终按原问题顺序取文字，不传业务编号。
  const matched = question.options.filter((option) => selected.has(option.id));
  return matched.length === selected.size ? matched.map(({ label }) => label) : [];
}

export function mappedAnswer(
  question: RegistrationQuestion,
  value: RegistrationAnswer["value"],
): RegistrationProfileFields | null {
  if (!question.active || (question.target !== "role" && question.target !== "skills")) return null;
  const values = textOf(question, value);
  if (!values.length || (question.target === "role" && values.length !== 1)) return null;
  const data = question.target === "role" ? { role: values[0] } : { skills: values };
  const checked = RegistrationProfileFields.safeParse(data);
  return checked.success ? checked.data : null;
}

export function checkMapping(question: RegistrationQuestion, value: RegistrationAnswer["value"]) {
  if (question.target !== "role" && question.target !== "skills") return;
  if (mappedAnswer(question, value)) return;
  const limit =
    question.target === "role"
      ? `身份最多 ${limits.profileRole} 字`
      : `技能最多 ${limits.profileSkills} 项，每项最多 ${limits.profileSkill} 字，请去掉重复项`;
  throw new AppError("validation_failed", limit + "，请将联系方式单独填写");
}
