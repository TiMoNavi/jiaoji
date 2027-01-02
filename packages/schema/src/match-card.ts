import { z } from "zod";
import { ImageRef } from "./common";
import { RichLine, richLineToText } from "./blocks/define";
import { stackBlock } from "./blocks/p2";
import type { ProfileData, ProfileFact } from "./profile-data";

const lines = z.array(z.string().min(1).max(500)).max(12);

const detailLine = z.strictObject({
  title: z.string().min(1).max(120),
  detail: z.string().min(1).max(500).optional(),
});
const timelineItem = detailLine.extend({
  period: z.string().min(1).max(40).optional(),
  location: z.string().min(1).max(40).optional(),
});
const statistic = z.strictObject({
  value: z.string().min(1).max(20),
  label: z.string().min(1).max(60),
  basis: z.string().min(1).max(80),
});

export const MatchPersonCard = z.strictObject({
  tags: z.array(z.string().min(1).max(24)).max(12).optional(),
  strengths: z.array(z.string().min(1).max(12)).max(5).optional(),
  interests: z.array(detailLine).max(12).optional(),
  timeline: z.array(timelineItem).max(12).optional(),
  stats: z.array(statistic).max(6).optional(),
  avatar: ImageRef.optional(),
  tagline: z.string().max(160),
  identity: lines,
  work: lines,
  offers: lines,
  needs: z.array(z.string().min(1).max(300)),
});
export type MatchPersonCard = z.infer<typeof MatchPersonCard>;

// 卡片中的文字只用纯文本。即使账号或链接夹在一句自述中，也不把原句的一部分拼成新的陈述。
const address =
  /(?:@|&#64;|&commat;|https?:|www\.|[\w-]+\.(?:com|cn|net|io|org|me|dev|app)(?!\w)|(?:\d[ ().+-]*){7,}|\[CONTACT_|<[^>]+>)/iu;
const account =
  /(?:微信号|公众号|社交账[号戶户]|联系(?:我|方式)|\b(?:wx|vx|qq|wechat|weixin|telegram|discord|instagram)\b|(?:小红书|抖音|微博|微信|知乎|快手|豆瓣|哔哩哔哩|B站|github|linkedin|twitter|xhs|wx|vx|qq)(?:号|账[号户]|帐号|昵称|主页|ID|(?:名|账号)?(?:是|为|叫|搜|找|同名)|[:：\s/]|[a-z\d_-]))/iu;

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
  const text = shortLine(value, 500);
  if (text && lines.length < 12 && !lines.includes(text)) lines.push(text);
}

function illustrated(fact: ProfileFact) {
  const { data } = fact;
  const title = matchCardText(data.title ?? data.name);
  const description = matchCardText(data.description ?? data.note ?? firstDetail(data.details));
  if (!title || /^(?:我做过的事|我负责的部分|我能负责的部分)$/u.test(title))
    return description || fact.text;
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
function attribution(fact: ProfileFact) {
  const { contribution, stage } = fact.data;
  const detail = [contributions.get(String(contribution)), stages.get(String(stage))]
    .filter(Boolean)
    .join("，");
  return detail ? "（" + detail + "）" : "";
}

function addStatistic(card: MatchPersonCard, fact: ProfileFact) {
  const { value, label, basis } = fact.data;
  const row = statistic.safeParse({
    value: matchCardText(value),
    label: matchCardText(label),
    basis: matchCardText(basis),
  });
  if (row.success && (card.stats?.length ?? 0) < 6) (card.stats ??= []).push(row.data);
}

function shortLine(value: unknown, max: number) {
  const text = matchCardText(value);
  return text.length <= max ? text : "";
}

const storyCondition =
  /(?:若(?!干)|如果|如有|要是|万一|假设|假如|倘|前提|除非|只要|只有|一旦|即使|即便|无论|虽然|尽管|因为|由于|为了|有机会|有条件|有预算|有经费|有时间|的话|情况下|条件下)/u;
const storyTime =
  /^(?:当(?!过|选|作|任)|每当|等到|等有|待|直到)|(?:时|期间|之际|以来|之初|前|后|为止|那年|去年|今年|上周|上月|[春夏秋冬]天|\d年|\d月|\d日)$/u;
const storyQualification =
  /(?:但|然而|其实|却|不|未|没|而非|并非|并无|仅|只是|尚|前提|除非|才能|如果|才会|[,，；;]\s*只)/u;

// 一条经历的原话可能跨行。逗号两侧直接接回；没有标点的独立条目只在需要上下文时连读。
function firstDetail(details: unknown) {
  if (!Array.isArray(details)) return "";
  let text = "";
  for (const item of details) {
    const parsed = RichLine.safeParse(item);
    if (!parsed.success) break;
    const line = richLineToText(parsed.data).trim();
    if (!line) continue;
    const joined = /[,，；;：:]$/u.test(text) || /^[,，；;：:]/u.test(line);
    if (text && !joined) {
      const last =
        text
          .split(/[,，；;\n]/u)
          .at(-1)
          ?.trim() ?? "";
      const pending = storyCondition.test(last) || storyTime.test(last);
      if (!pending && !storyCondition.test(line) && !storyQualification.test(line)) break;
      text += "\n";
    }
    text += line;
    if (/[。！？!?]/u.test(line)) break;
  }
  return text;
}

function firstClause(value: string) {
  // 先限定到第一句。后文的转折不应让整段都挤进卡片，句内的条件或否定则必须保留。
  const sentence = value.match(/^[^。！？!?]+[。！？!?]*[”’」』）】"]*/u)?.[0].trim() || value;
  const lead = sentence.split(/[,，](?!\d)|[；;。！？!?\r\n]/u, 1)[0]?.trim();
  if (!lead || /[？?]/u.test(sentence)) return sentence;
  if (
    storyCondition.test(sentence) ||
    storyTime.test(lead) ||
    storyQualification.test(sentence.slice(lead.length))
  )
    return sentence;
  return lead;
}

// 旧快填只有“项目名：具体工作”。先检查整条原文，再去掉与标题逐字相同的前缀。
function legacyDetail(fact: ProfileFact, title: string, placeholder: boolean) {
  const text = matchCardText(fact.text);
  if (text.startsWith(title)) {
    const after = text.slice(title.length).trimStart();
    if (/^[：:]/u.test(after)) return after.slice(1).trim();
  }
  return placeholder ? text : "";
}

function storyLine(fact: ProfileFact) {
  const { block, data } = fact;
  const rawTitle = matchCardText(data.title ?? data.name);
  if (!rawTitle) return;
  const raw = data.description || data.note || firstDetail(data.details);
  const summary = fact.aiUse.includes("match_cite") ? matchCardText(fact.cardSummary) : "";
  if (block === "interests") return { title: rawTitle, detail: shortLine(raw, 500) };
  const placeholder = /^(?:我做过的事|我负责的部分|我能负责的部分)$/u.test(rawTitle);
  const source = raw ? matchCardText(raw) : legacyDetail(fact, rawTitle, placeholder);
  const text = summary || shortLine(firstClause(source), 500);
  if (placeholder && (!text || text === rawTitle)) return;
  return { title: placeholder ? text : rawTitle, detail: placeholder ? "" : text };
}

function addStory(card: MatchPersonCard, fact: ProfileFact) {
  const { block, data } = fact;
  const story = storyLine(fact);
  if (!story) return;
  const { title, detail } = story;
  const line = {
    title: attribution(fact) + title,
    ...(detail && detail !== title ? { detail } : {}),
  };
  if (line.title.length > 120) return;
  if (block === "interests") {
    if ((card.interests?.length ?? 0) < 12) (card.interests ??= []).push(line);
    return;
  }
  const period = shortLine(data.period, 40);
  const location = shortLine(data.location, 40);
  if ((card.timeline?.length ?? 0) < 12)
    (card.timeline ??= []).push({
      ...line,
      ...(period ? { period } : {}),
      ...(location ? { location } : {}),
    });
}

function about(card: MatchPersonCard, fact: ProfileFact) {
  const { data } = fact;
  if (data.kind === "now") add(card.identity, data.position);
  if (data.kind === "tags" && Array.isArray(data.tags)) {
    for (const tag of data.tags) {
      const text = shortLine(tag, 24);
      if (text) add((card.tags ??= []), text);
    }
  }
  if (data.kind !== "info") return;
  if (data.label === "会什么" || data.label === "技能") add(card.offers, data.value);
  if (["身份", "职业", "职位", "专业", "方向", "学校", "公司", "角色"].includes(String(data.label)))
    add(card.identity, data.value);
}

function spread(card: MatchPersonCard, fact: ProfileFact) {
  const { block, data, text } = fact;
  if (block === "cover") card.tagline = shortLine(data.headline ?? text, 160);
  else if (block === "about") about(card, fact);
  else if (["projects", "featured", "experience"].includes(block)) {
    add(card.work, attribution(fact) + illustrated(fact));
    addStory(card, fact);
    add(card.offers, data.resources);
  } else if (block === "offers" || block === "collaboration") add(card.offers, illustrated(fact));
  else if (block === "stats") addStatistic(card, fact);
  else if (block === "interests") addStory(card, fact);
  else if (block === "strengths") {
    const word = shortLine(data.word, 12);
    if (word && (card.strengths?.length ?? 0) < 5) add((card.strengths ??= []), word);
    add(card.offers, word);
  } else if (block === "stack") {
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
