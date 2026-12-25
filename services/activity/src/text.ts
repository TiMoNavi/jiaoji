import { AppError, redactContacts } from "@jiaoji/server";

/** 队伍和项目是本场成员都能看的内容，和广场一样不收联系方式 */
export function rejectContacts(...texts: string[]) {
  if (texts.some((text) => redactContacts(text).text !== text)) {
    throw new AppError(
      "validation_failed",
      "这里不要写手机号、邮箱、微信号。联系方式请放在个人主页里，由你决定给谁看",
    );
  }
}

export function assertBefore(closesAt: string | null, now: Date, what: string) {
  if (closesAt && Date.parse(closesAt) < now.getTime()) {
    throw new AppError("conflict", `${what}已经截止了`);
  }
}
