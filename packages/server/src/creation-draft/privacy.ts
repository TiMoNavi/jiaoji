import { isDraftSource } from "@jiaoji/schema";
import { redactContacts, redactMaterial, redactionLabels } from "../privacy";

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

/** 只在识别副本里接回断开的号码和邮箱，按原文位置替换，保留其他换行。 */
function wrappedContacts(text: string) {
  if (!/[\r\n\t]/u.test(text)) return text;
  const indices: number[] = [];
  const joined = text.replace(/\s+|\S+/gu, (part: string, offset: number) => {
    if (/[\r\n\t]/u.test(part)) return "";
    for (let n = 0; n < part.length; n++) indices.push(offset + n);
    return part;
  });
  const spans: { start: number; end: number; label: string }[] = [];
  const positions = { phone: 0, email: 0 };
  redactMaterial(joined, (kind, value) => {
    if (kind !== "phone" && kind !== "email") return value;
    const index = joined.indexOf(value, positions[kind]);
    if (index < 0) return value;
    positions[kind] = index + value.length;
    const start = indices[index]!;
    const end = indices[index + value.length - 1]! + 1;
    if (end - start > value.length)
      spans.push({ start, end, label: "[" + redactionLabels[kind] + "]" });
    return value;
  });
  let result = text;
  for (const item of spans.sort((a, b) => b.start - a.start))
    result = result.slice(0, item.start) + item.label + result.slice(item.end);
  return result;
}

/** 短标签适用于有字数限制的表单，不能用来回填文案。 */
export function maskDraftContacts(text: string) {
  const masked = redactContacts(wrappedContacts(text));
  return masked.items.reduce(
    (value, { kind, placeholder }) =>
      value.replaceAll(placeholder, "[" + redactionLabels[kind] + "]"),
    masked.text,
  );
}

function removeContacts(text: string) {
  const masked = maskDraftContacts(text).replace(label, " ");
  return redactMaterial(masked, () => " ")
    .replace(address, " ")
    .replace(channel, " ");
}

/** 话里有没有真正的号码、账号或网址。只是提到“微信”“联系方式”不算，助手要能解释怎么加好友。 */
export function hasContactValue(text: string) {
  const normal = normalize(text);
  return removeContacts(normal) !== normal;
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
  const clean = removeContacts(text).trim();
  return hasDraftContact(clean) ? "" : clean;
}

/** 引用的已发布片段不能在删字后改变原意。 */
export function draftReference(text: string) {
  return !hasDraftContact(text) && isDraftSource(text);
}
