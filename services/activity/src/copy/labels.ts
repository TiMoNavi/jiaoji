import type { z } from "zod";
import { InviteCode } from "@jiaoji/schema";
import { AppError, redactMaterial } from "@jiaoji/server";
export function previous<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError("validation_failed", "原活动的板块设置有误，请在原活动中修正后再复制");
  }
  return result.data;
}

// 只沿用简短标签。说明、地址、讲者、链接和自由填写的内容不属于可复制的规则。
const shortLabel = /^[\p{L}\p{N} ·（）()、+&-]+$/u;
const privateHint =
  /口令|密码|邀请码|核验码|签到码|讲者|会场|地址|微信|电话|邮箱|password|invite|token|\d{5,}|\d{4}[-年]\d{1,2}/iu;

export function copyLabel(label: string, fallback: string) {
  const text = label.trim().normalize("NFKC");
  if (!shortLabel.test(text) || privateHint.test(text) || redactMaterial(text) !== text) {
    return fallback;
  }
  const tokens = text.match(/[a-z0-9]+/gi) ?? [];
  const containsCode = tokens.some((token) => {
    const candidate = /\d/.test(token) ? token.toUpperCase() : token;
    return InviteCode.safeParse(candidate).success;
  });
  return containsCode ? fallback : label.trim();
}
