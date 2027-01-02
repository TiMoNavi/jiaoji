import { isDraftSource, type ApplicationDraft } from "@jiaoji/schema";
import { redactMaterial } from "@jiaoji/server";

const numbers = /\d+/gu;

/**
 * 程序只查能准确判断的：格式、联系方式、凭空多出来的数字。
 * 意思对不对由 jiaoji-application-checker 核对，语气由写的人管。不要在这里加允许用词的词表。
 */
export function problemInMessage({ message, mine, theirs, need }: ApplicationDraft) {
  if (!isDraftSource(message) || /[\r\n]/u.test(message)) return "要写成一行能直接发出的话";
  if (redactMaterial(message) !== message) return "不能写联系方式、账号或链接";
  const known = new Set([mine, theirs, need ?? ""].join(" ").normalize("NFKC").match(numbers));
  if ((message.normalize("NFKC").match(numbers) ?? []).some((value) => !known.has(value)))
    return "数字在双方写过的事里找不到，请按原文改";
}
