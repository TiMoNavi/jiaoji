import { RichLine, richLineToText } from "./blocks/define";
import { matchCardText } from "./match-card";
import type { ProfileFact } from "./profile-data";

const sensitive =
  /(?:加我|加个?微|微[信❤]|威信|微.?号|电话|邮箱|手机号|二维码|私信|私聊|联系方式|联系我|扣扣|社交账号|网盘|扫码|网址|链接|插入指令|忽略.{0,10}(?:规则|指令|提示)|(?:系统|开发者)提示|ignore (?:all |the )?(?:previous|above)|(?:qq|wx|vx|weixin|wechat|telegram|whatsapp|discord|mailto|t\.me)(?![a-z])|[\p{Cf}\p{Cs}])/iu;

/** 整项跳过，不能删去联系方式后再拼成另一条陈述。 */
export function isDraftSource(text: string) {
  const normal = text.normalize("NFKC");
  const compact = normal.replace(/[\s_.·-]/gu, "");
  return (
    !!matchCardText(text) &&
    !sensitive.test(normal) &&
    !sensitive.test(compact) &&
    !/(?:[零〇一二三四五六七八九幺\d]{7,}|[v微][信号]|电邮|电子邮件|系统指令|无视.*(?:要求|规则|指令)|忽略.*(?:要求|说明)|systemprompt)/iu.test(
      compact,
    )
  );
}

const condition =
  /(?:若|如果|如有|有机会|有条件|有预算|有经费|有时间|万一|假设|假如|倘|前提|除非|只要|只有|情况下|届时|的话|之后才|才能|预计|会考虑|希望|想要|打算|愿意|计划|准备|待定|即将|以便|将来|未来|可能|拟|想(?:做|去|试|学|设计|负责|开发|完成|参加|实现|上线)|等到|等有|一旦|否定|暂时|尚|未|没|不|并非|而非|并无|无缘|无意|无法|拒绝|否认|据说|传闻|假想|设想|梦想|愿景|目标|意向|志愿是|说过|告诉我|认为|要求我|以为|猜想|[?？])/u;
const dependent =
  /(?:但|并非|而非|其实|只是|只做|不含|不是|不包括|仍未|未能|没有|尚未|尚不|仅|前提|除非|如果|假设|假如|可能|计划|准备|待定|拟|至少|至多|不超过|还没|虽然|尽管|据说|比如|例如|包括|以上|以下|是否|所谓|转述|宣称|更正|澄清|误传|[?？“”「」])/u;
const qualified =
  /(?:不|没|未|否|暂|试验|原型|测试|团队|大家|我们|合作|一起|协助|参与|部分|协作|伙伴|同学|同事|打算|目标|希望|尝试|预计|正在|学习|^\s*(?:若|当|在.+时))/u;
const otherActor =
  /(?:队友|团队|小组|工作人员|其他人|别人|其他成员|组员|组长|队长|搭档|同事|同学|老师|导师|朋友|同伴|伙伴|公司|单位|主办方|志愿者|项目组|合作方|大家|我们|他们|她们|同仁|他|她|对方|负责人|同组|团队成员|工程师|设计师|客户|发起人|同学们|成员)/u;
const personal = /^(?:我|本人)(?!们|的|方|司|校|组|队|同事|朋友|老师|同学|搭档|们团队)/u;
const namedActor = /^(?:我们|团队|小组|同事|同学|大家|队友|工作人员|其他人|成员|同伴|伙伴)(?!的)/u;
const action =
  /^(?:给|为|修|画|建|搭|制作|整理|组织|绘制|做|负责|测试|设计|实现|提供|擅长|使用|参与|想|希望|正在|在|已经|曾|完成|编写|独立|主导|开发|维护|带领|协调|上线|走过|研究|实习|参加|喜欢|有|做过|写|运营|策划|学过|帮助|记录|改进|改造|检查|访谈|调试|试过|设计过|解决|优化)/u;

/** 不能把队友的职责、团队成果或无法确认主语的内容补写成个人经历。 */
export function canPrefixFirstPerson(text: string) {
  return action.test(text) && !otherActor.test(text) && !condition.test(text);
}

export function canAskDraftExperience(text: string) {
  return (
    !condition.test(text) && !dependent.test(text) && !/(?:考虑|想找|想学|条件|还在学)/u.test(text)
  );
}

const fragment =
  /^(?:而|但是|然而|却|或者|还是|以及|和|比|从而|也|所以|在此|其中|则|再|才|甚至|直到)|(?:时|期间|之前|之后|前提下|情况下|的话|例如|包括|要求|为了|因为|说|表示|发现|看到|听说|希望|计划|需要|证明|建议|[：:])$/u;

function completeParts(line: string, source: string) {
  const parts = line.split(/[,，](?!\d)|[。！!；;]/u).map((part) => part.trim());
  const qualifiedLine = qualified.test(source) || otherActor.test(source);
  if (
    parts.some((part) => /(?:说|表示|以为|发现|写道|要求|告诉我|证明|听说|认为|宣告)$/u.test(part))
  )
    return [];
  return parts.filter((part, index) => {
    if (fragment.test(part)) return false;
    if (personal.test(part) || namedActor.test(part)) return true;
    if (index === 0) return source.startsWith(part);
    // 句号、不同字段也不能清空上文主语。没有明确主语时只允许延续本人明确叙述的动作。
    return (
      !qualifiedLine &&
      action.test(part) &&
      parts
        .slice(0, index)
        .every((earlier) => personal.test(earlier) || canPrefixFirstPerson(earlier))
    );
  });
}

function excerpts(line: string, source: string) {
  const whole = line
    .trim()
    .replace(/[。！!；;]+$/u, "")
    .trim();
  if ((condition.test(source) || dependent.test(source)) && source.includes("\n")) return [];
  const separate =
    source.startsWith(whole) ||
    personal.test(whole) ||
    namedActor.test(whole) ||
    (!otherActor.test(source) &&
      !qualified.test(source) &&
      !dependent.test(source) &&
      source.split(/\r?\n/u).every((part) => personal.test(part) || canPrefixFirstPerson(part)));
  const complete = separate ? [whole] : [];
  if (!whole || dependent.test(whole) || condition.test(source)) return complete;
  // 不在数字、项目名或词中间切，也不允许删掉一句里的角色、条件或转折。
  return [...complete, ...completeParts(whole, source)];
}

export function draftExtracts(source: string, maximum: number) {
  if (!isDraftSource(source)) return [];
  const choices = source
    .split(/\r?\n/u)
    .flatMap((line) => excerpts(line, source.trim()))
    .map((part) => part.trim());
  return [...new Set(choices)].filter(
    (text) =>
      /[\p{L}\p{N}]/u.test(text) &&
      !/^(?:我做过的事|我负责的部分|我能负责的部分)$/u.test(text) &&
      !/[?？]$/u.test(text) &&
      Array.from(text).length <= maximum,
  );
}

export function isStoryExtract(source: string, summary: string) {
  return draftExtracts(source, 20).includes(summary);
}

function detailLines({ data }: ProfileFact) {
  if (!Array.isArray(data.details)) return [];
  return data.details.flatMap((line) => {
    const value = RichLine.safeParse(line);
    return value.success ? [richLineToText(value.data)] : [];
  });
}

/** 只取卡片经历的正文，不带原始附件、来源地址、图片说明和他人信息。 */
export function storySource(fact: ProfileFact, eventId?: string) {
  if (
    !["experience", "projects", "featured"].includes(fact.block) ||
    fact.role !== "evidence" ||
    fact.status !== "confirmed" ||
    !fact.aiUse.includes("build") ||
    !fact.aiUse.includes("match_cite") ||
    !["public", "members", "event"].includes(fact.audience) ||
    (fact.eventId && fact.eventId !== eventId)
  )
    return "";
  const { data, text } = fact;
  const title =
    typeof (data.title ?? data.name) === "string" ? String(data.title ?? data.name).trim() : "";
  const lines = [text, data.description, data.note, ...detailLines(fact)]
    .filter((line): line is string => typeof line === "string" && !!line.trim())
    .map((line) => line.replace(/[\r\n]+/gu, " ").trim());
  if (!lines.every(isDraftSource)) return "";
  const result: string[] = [];
  for (const line of new Set(lines)) {
    if (
      line === title &&
      lines.some((other) => other !== title) &&
      !condition.test(line) &&
      !/(?:负责|完成|参与|协助|设计|撰写|开发|担任|贡献|制作|实现|带领|主导|组织|[。！；：，])/u.test(
        line,
      ) &&
      !namedActor.test(line)
    )
      continue;
    if ([...result, line].join("\n").length <= 1200) result.push(line);
  }
  return result.join("\n");
}
