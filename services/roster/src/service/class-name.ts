import { redactContacts } from "@jiaoji/server";

export const classColumn = /班级|^class(?:[ _-]?name)?$/i;

/** 班级只用作报表标签。兼容全角输入，拒绝公式与联系方式。 */
export function validClassName(value: string) {
  if (!value.trim() || value.length > 80 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return false;
  const normalized = value.normalize("NFKC").trim();
  return !/^[=+@-]/.test(normalized) && redactContacts(normalized).items.length === 0;
}
