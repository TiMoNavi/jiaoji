import { RichLine, richLineToText } from "./blocks/define";
import { matchCardText } from "./match-card";
import type { ProfileFact } from "./profile-data";

const sensitive =
  /(?:加我|加个?微|微[信❤]|威信|微.?号|电话|邮箱|手机号|二维码|私信|私聊|联系方式|联系我|扣扣|社交账号|网盘|扫码|网址|链接|插入指令|忽略.{0,10}(?:规则|指令|提示)|(?:系统|开发者)提示|ignore (?:all |the )?(?:previous|above)|(?:qq|wx|vx|weixin|wechat|telegram|whatsapp|discord|mailto|t\.me)(?![a-z])|[\p{Cf}\p{Cs}])/iu;

/** 整项跳过，不能删去联系方式后再拼成另一条陈述。 */
export function isDraftSource(text: string) {
  const normal = text.normalize("NFKC");
  return (
    !!matchCardText(text) && !sensitive.test(normal) && !sensitive.test(normal.replace(/\s/gu, ""))
  );
}

const dependent =
  /(?:但|并非|而非|其实|只是|只做|不含|不是|不包括|仍未|未能|没有|尚未|尚不|仅|前提|除非|如果|假设|假如|可能|计划|准备|待定|拟|至少|至多|不超过|还没|虽然|尽管|据说|比如|例如|包括|以上|以下|是否|所谓|转述|宣称|更正|澄清|误传|[?？“”「」])/u;
const qualified =
  /(?:不|没|无|未|否|暂|试验|原型|测试|团队|大家|我们|合作|一起|协助|参与|部分|协作|伙伴|同学|同事|打算|目标|希望|尝试|预计|正在|学习|^\s*(?:若|当|在.+时))/u;

function excerpts(line: string) {
  const whole = line
    .trim()
    .replace(/[。！!；;]+$/u, "")
    .trim();
  if (!whole || dependent.test(whole)) return [whole];
  const sentences = whole.split(/[。！!；;]/u);
  if (qualified.test(whole)) return [whole];
  // 不在数字、项目名或词中间切，也不允许删掉一句里的角色、条件或转折。
  return [whole, ...sentences, ...sentences.flatMap((s) => s.split(/[,，](?!\d)/u))];
}

export function draftExtracts(source: string, maximum: number) {
  if (!isDraftSource(source)) return [];
  const choices = source
    .split(/\r?\n/u)
    .flatMap(excerpts)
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
  const lines = [text, data.description, data.note, ...detailLines(fact)]
    .filter((line): line is string => typeof line === "string" && !!line.trim())
    .map((line) => line.replace(/[\r\n]+/gu, " ").trim());
  if (!lines.every(isDraftSource)) return "";
  const result: string[] = [];
  for (const line of new Set(lines)) {
    if ([...result, line].join("\n").length <= 1200) result.push(line);
  }
  return result.join("\n");
}
