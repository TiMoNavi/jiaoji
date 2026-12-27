import { z } from "zod";
import { ImageRef } from "./common";
import { RichLine, richLineToText } from "./blocks/define";
import { stackBlock } from "./blocks/p2";
import type { ProfileData, ProfileFact } from "./profile-data";

const lines = z.array(z.string().min(1).max(500)).max(12);

export const MatchPersonCard = z.strictObject({
  avatar: ImageRef.optional(),
  tagline: z.string().max(160),
  identity: lines,
  work: lines,
  offers: lines,
  needs: z.array(z.string().min(1).max(300)),
});
export type MatchPersonCard = z.infer<typeof MatchPersonCard>;

// 卡片仅展示纯文字。即使账号或链接夹在一句自述中，也不把原句的一部分拼成新的陈述。
const address =
  /(?:@|&#64;|&commat;|https?:|www\.|[\w-]+\.(?:com|cn|net|io|org|me|dev|app)(?!\w)|(?:\d[ ().+-]*){7,}|\[CONTACT_|<[^>]+>)/iu;
const account =
  /(?:微信号|公众号|社交账[号戶户]|联系(?:我|方式)|\b(?:wx|vx|qq|wechat|weixin|telegram|discord|instagram)\b|(?:小红书|抖音|微博|微信|知乎|快手|豆瓣|哔哩哔哩|B站|github|linkedin|twitter|xhs|wx|vx|qq)(?:号|账[号户]|帐号|昵称|主页|ID|[:：\s/]|[a-z\d_-]))/iu;

export function matchCardText(value: unknown) {
  if (typeof value !== "string") return "";
  const normalized = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  return address.test(normalized) || account.test(normalized) ? "" : value.trim();
}

function cardAvatar({ owner, meta }: ProfileData): ImageRef | undefined {
  const { avatar, handle } = owner;
  const src = avatar?.src;
  if (!src || /[\\#\s]/u.test(src)) return;
  const media = /^[\da-f-]{36}(?:\?event_id=[\da-f-]{36})?$/iu;
  const member = handle && /^[\w-]+$/u.test(handle);
  const path = member ? "/api/profiles/" + handle + "/media/" : "";
  const personal = "/api/me/profile/media/";
  const accountPath = "/api/avatars/" + handle + "?v=";
  const allowed =
    (path && src.startsWith(path) && media.test(src.slice(path.length))) ||
    (member && src.startsWith(accountPath) && /^\d+$/u.test(src.slice(accountPath.length))) ||
    (meta.draftVersion !== undefined &&
      src.startsWith(personal) &&
      media.test(src.slice(personal.length)));
  if (!allowed) return;
  return { src, alt: matchCardText(avatar.alt), ...(avatar.fit ? { fit: avatar.fit } : {}) };
}

function add(lines: string[], value: unknown) {
  const text = matchCardText(value).slice(0, 500);
  if (text && lines.length < 12 && !lines.includes(text)) lines.push(text);
}

function illustrated(fact: ProfileFact) {
  const { data } = fact;
  const title = matchCardText(data.title ?? data.name);
  const detail = Array.isArray(data.details) ? RichLine.safeParse(data.details[0]) : undefined;
  const description = matchCardText(
    data.description ?? data.note ?? (detail?.success ? richLineToText(detail.data) : ""),
  );
  if (!title || title === "我做过的事") return description || fact.text;
  if (!description || title === description) return title;
  return title + "：" + description;
}

const contributions = new Map([
  ["individual", "个人完成"],
  ["lead", "主导"],
  ["core", "核心成员"],
  ["member", "参与"],
  ["contributor", "部分贡献"],
]);
const stages = new Map([
  ["idea", "想法"],
  ["prototype", "原型"],
  ["beta", "试用"],
  ["launched", "已上线"],
  ["archived", "已归档"],
]);
function projectLine(fact: ProfileFact) {
  const { contribution, stage } = fact.data;
  const detail = [contributions.get(String(contribution)), stages.get(String(stage))]
    .filter(Boolean)
    .join("，");
  const text = illustrated(fact);
  return detail ? "（" + detail + "）" + text : text;
}
function about(card: MatchPersonCard, fact: ProfileFact) {
  const { data } = fact;
  if (data.kind === "now") add(card.identity, data.position);
  if (data.kind !== "info") return;
  if (data.label === "会什么" || data.label === "技能") add(card.offers, data.value);
  if (["身份", "职业", "职位", "专业", "方向", "学校", "公司", "角色"].includes(String(data.label)))
    add(card.identity, data.value);
}

function spread(card: MatchPersonCard, fact: ProfileFact) {
  const { block, data, text } = fact;
  if (block === "cover") card.tagline = matchCardText(data.headline ?? text).slice(0, 160);
  else if (block === "about") about(card, fact);
  else if (["projects", "featured", "experience"].includes(block)) {
    add(card.work, projectLine(fact));
    add(card.offers, data.resources);
  } else if (block === "offers" || block === "collaboration") add(card.offers, illustrated(fact));
  else if (block === "strengths") add(card.offers, data.word);
  else if (block === "stack") {
    const stack = stackBlock.item.safeParse(data);
    if (stack.success)
      for (const item of stack.data.items)
        if (item.level !== "learning") add(card.offers, item.name);
  }
}

/** 输入是按同场受众裁剪过的页面。预览与正式卡片共用映射，服务另行核验发布版和本次入场。 */
export function matchPersonCard(profile: ProfileData, needs: readonly string[]): MatchPersonCard {
  const avatar = cardAvatar(profile);
  const card: MatchPersonCard = {
    ...(avatar ? { avatar } : {}),
    tagline: "",
    identity: [],
    work: [],
    offers: [],
    needs: [],
  };
  const facts = new Map(profile.facts.map((fact) => [fact.id, fact]));
  for (const block of profile.layout.blocks) {
    if (block.hidden) continue;
    for (const id of block.factIds) {
      const fact = facts.get(id);
      if (!fact || fact.block !== block.type || fact.status !== "confirmed") continue;
      if (
        fact.audience === "owner" ||
        fact.audience === "connected" ||
        fact.role === "seek" ||
        fact.role === "link"
      )
        continue;
      spread(card, fact);
    }
  }
  card.needs = needs.map(matchCardText).filter((text) => text.length > 0 && text.length <= 300);
  return card;
}
