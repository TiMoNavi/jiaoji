import { matchCardText, type DiscoveryPerson, type MatchPersonCard } from "@jiaoji/schema";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";

function publicText(value?: string) {
  const text = matchCardText(value);
  if (!text || hideContacts(text) !== text) return "";
  if (
    /https?:\/\/|www\.|@[\p{L}\d_-]|(?:微信号?|小红书|微博|抖音|QQ|邮箱|联系方式|手机号码?|电话|weixin|wechat|vx)\s*[:：]/iu.test(
      text.normalize("NFKC"),
    )
  )
    return "";
  return text;
}
function first(lines: string[] = []) {
  return lines.map(publicText).filter(Boolean).slice(0, 2).join(" · ");
}

// 只展示本场卡片字段，绝不从完整画像、社交账号或推荐理由推断缺项。
export function cardText(person: DiscoveryPerson, card?: MatchPersonCard) {
  const name = publicText(person.display_name) || "本场成员";
  const reason = publicText(person.reason);
  const identity = first(card?.identity);
  const tagline = publicText(card?.tagline);
  const work = first(card?.work);
  const offers = first(card?.offers);
  const needs = person.kind === "review" ? "" : first(card?.needs);
  return { name, reason, identity, tagline, work, offers, needs };
}
