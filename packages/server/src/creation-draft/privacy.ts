import { isDraftSource } from "@jiaoji/schema";
import { redactContacts, redactMaterial } from "../privacy";

const label = /\[(?:CONTACT_[A-Z_]+\d*|手机号\d*|邮箱\d*|微信号\d*|身份证号\d*)\]/giu;
const address = /(?:https?:\/\/|www\.|mailto:|\/api\/)[^\s，。！？；]+/giu;
const channel =
  /(?:微\s*信(?:号)?|微号|威信|wechat|weixin|vx|wx|qq|扣扣|电报|telegram|whatsapp)[：:\s号是为_-]*[a-z\d_][a-z\d_-]{2,}/giu;

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[\p{Cf}]/gu, "")
    .replace(/[^\S\r\n]+/gu, " ");
}

function removeContacts(text: string) {
  const masked = redactContacts(text).text.replace(label, " ");
  return redactMaterial(masked, () => " ")
    .replace(address, " ")
    .replace(channel, " ");
}

/** 先检查原始字符串。序列化后换行和制表会变成转义字符，隔开号码和渠道。 */
export function hasDraftContact(text: string) {
  const normal = normalize(text);
  const compact = normal.replace(/\b\d{4}-\d\d-\d\d\b/gu, "日").replace(/[\s·_-]+/gu, "");
  return (
    [normal, compact].some((value) => removeContacts(value) !== value) ||
    /(?:[零〇一二三四五六七八九幺\d]{7,}|@|二维码|扫码|联系方式|社交账号)/iu.test(compact)
  );
}

/** 本人输入可保留联系方式以外的话。跨行拆分后仍有风险则整条不发。 */
export function draftIdea(text: string) {
  if (!hasDraftContact(text)) return text.trim();
  const clean = removeContacts(normalize(text)).trim();
  return hasDraftContact(clean) ? "" : clean;
}

/** 引用的已发布片段不能在删字后改变原意。 */
export function draftReference(text: string) {
  return !hasDraftContact(text) && isDraftSource(text);
}
