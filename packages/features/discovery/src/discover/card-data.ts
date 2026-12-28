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
function clean(lines: string[] = []) {
  return lines.map(publicText).filter(Boolean);
}

type Row = NonNullable<MatchPersonCard["timeline"]>[number];

function stories(rows: Row[] = []) {
  return rows.flatMap((row) => {
    const title = publicText(row.title);
    if (!title) return [];
    return [
      {
        title,
        detail: publicText(row.detail),
        period: publicText(row.period),
        location: publicText(row.location),
      },
    ];
  });
}

function statistics(rows: MatchPersonCard["stats"] = []) {
  return rows.flatMap((row) => {
    const value = publicText(row.value);
    const label = publicText(row.label);
    const basis = publicText(row.basis);
    return value && label && basis ? [{ value, label, basis }] : [];
  });
}

// 只展示本场卡片字段。头像由复核过的同场主页单独校验，不能直接使用卡片中的地址。
export function cardText(
  person: Pick<DiscoveryPerson, "display_name" | "reason" | "kind">,
  card?: MatchPersonCard,
) {
  const name = publicText(person.display_name) || "本场成员";
  const reason = publicText(person.reason);
  const fields: MatchPersonCard = {
    identity: clean(card?.identity),
    tagline: publicText(card?.tagline),
    work: clean(card?.work),
    offers: clean(card?.offers),
    needs: person.kind === "review" ? [] : clean(card?.needs),
    tags: clean(card?.tags),
    strengths: clean(card?.strengths),
    interests: stories(card?.interests),
    timeline: stories(card?.timeline),
    stats: statistics(card?.stats),
  };
  return { name, reason, fields };
}
