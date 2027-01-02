import {
  canAskDraftExperience,
  isDraftSource,
  type ApplicationDraft,
  type ApplicationTopic,
} from "@jiaoji/schema";
import { redactMaterial } from "@jiaoji/server";

const tokenizer = new Intl.Segmenter("zh", { granularity: "word" });
const request =
  /请教|请问|聊|交流|讨论|探讨|认识|问问|想问|听听|想听|说说|分享一下|一起看看|请你|请您|能否|能不能|方便|帮我|怎么|如何|怎样|要不要|^可以一起|可不可以/u;
const practice = /当时|最初|经验|做法|取经|怎么做的|如何做的|怎么.{0,8}的[呢吗呀]?[?？]/u;
const nonPersonal = /我们|团队|小组|队友|他们|她们|别人|同事|伙伴负责|朋友负责|其他人|其他成员/u;
const uncertain =
  /不(?:是|会|能|曾|负责)|没有|没做|从未|并未|还未|尚未|未曾|假如|如果|计划|打算|准备|想学|想做|可能|曾考虑|预计|希望做|拟做|即将/u;
const limits =
  /参与|协助|配合|帮着|辅助|合作|共同|联合|团队|队友|小组|尝试|学习|练习|原型|试验版|测试版|部分|仅限|尚在|还在学|打算|计划|准备|试做|打样/gu;
const capability = /(?:我|本人|你|您)(?:能|会)|可以|擅长|愿意|能够|能帮|能做|会做|会画|会写|会用/u;
const completed =
  /(?:曾经|已完成|已上线|上线|获奖|夺冠|拿下|[画做写修建搭测调排试剪录拍][了过]|[\p{L}]{2}过|成了|完成了|负责了|设计了|开发了)/u;

// 只允许原话之外的口语衔接和邀请用语。按词核对，不要求逐句复述。
const conversation =
  /你好|您好|嗨|哈喽|看到|看了|读到|读了|注意到|留意到|提到|说到|看见|了解到|介绍|分享|写的|说的|资料|刚好|正好|正巧|恰好|最近|目前|现在|这次|这场|正在|一直想|正想|也想|很想|希望|觉得|挺|很|有意思|感兴趣|对上|关于|对于|这方面|这块|这部分|方面|这个|那个|话题|这件事|上面|这里|其中|可以|能够|愿意|这边|一点|一下|一起|一个|一块|帮忙|找人|请人|需要|请你|打个招呼|认识|互相|相互|聊一聊|聊聊|交流|请教|请问|探讨|讨论|讲讲|分享一下|问问|说说|听听|看看|聊|具体|方便|能否|能不能|怎么|怎样|如何|当时|最初|经验|做法|思路|建议|想法|过程|问题|部分|[我你您在是的过了这那有和与跟向找想请看帮问听说聊给为来去做上里下呢吗呀啊吧就着都还很能也正更个再可多点些一起]/gu;
const questionWords =
  /处理|入手|考虑|开始|取舍|选择|安排|解决|改进|实现|设计|判断|推进|测试|优化|建议|注意|适合|合适|愿不愿意|可不可以|是不是|有没有|要不要|看看|能否|为什么|怎么办|变成|留下来|弄清楚|弄明白|清楚|出在|出自|从哪|哪儿|哪里|哪个|哪些|什么时候|地方|时候|方式|办法|方法|这么|这样|这种|这些|这里|那里|这步|那步|那种|[从哪又把该得先或再更]/gu;
const numbers =
  /[+-]?(?:[0-9]+(?:\.[0-9]+)?[十百千万亿]*|[零〇一二两三四五六七八九十百千万亿]+(?:点[零〇一二三四五六七八九]+)?)(?:%|小时|分钟|公里|千米|厘米|毫米|公斤|万元|人次|个人|[倍次份名个天年月条版场项只人种件本套家台所张段幅处组页部座辆首支幅米元秒期届位枚款])?/gu;

// 邀请可以把两件事概括成一个讨论对象。仅在提议交流时，接受各取一个已有汉字的短词。
function sharedSubject(word: string, sources: string[]) {
  if (
    !/^\p{Script=Han}{2}$/u.test(word) ||
    /奖|冠|金|亿|赢|售|销|首|第|榜|成|功|投|职|导|师|专|赚|利|钱/u.test(word)
  )
    return false;
  const [a, b] = word;
  return sources.some(
    (first, i) => first.includes(a!) && sources.some((second, j) => j !== i && second.includes(b!)),
  );
}

function invitation(text: string) {
  return text
    .replace(/(?:看|听|读|试|聊)一(?:下|段|点|眼|遍|步|句|会儿)/gu, " ")
    .replace(
      /(?:一起|一块|一下|一点|一直想|聊一聊|[这那哪]一(?:步|点|环|块|段|类|种|项|个))/gu,
      " ",
    );
}

function normalized(text: string) {
  return text.normalize("NFKC").toLowerCase();
}

function quantities(text: string) {
  const compact = text.replace(/\s+/gu, "");
  return Array.from(compact.matchAll(numbers), (match) => {
    // 连同量词后紧接的对象核对，避免同一句中两组数量彼此调换。
    const object = compact.slice(match.index + match[0].length).match(/^[\p{L}]{1,2}/u)?.[0];
    return match[0] + (object ?? "");
  });
}

function supported(text: string, sources: string[], asking: boolean) {
  const originals = sources.map(normalized);
  const words = normalized(text);
  const numeric = asking ? invitation(words) : words.replace(/一起|一下|一点|一直想/gu, "");
  // 量词属于数值的一部分。“十三条”和“12 条”都不能为换掉十位或改了单位的说法背书。
  const allowed = new Set(originals.flatMap(quantities));
  if (quantities(numeric).some((amount) => !allowed.has(amount))) return false;
  const discuss = asking && /聊|交流|讨论|探讨|请教|看看|问问/u.test(words);
  const masked = (asking ? numeric.replace(questionWords, " ") : words).replace(conversation, " ");
  for (const word of tokenizer.segment(masked)) {
    if (!word.isWordLike || originals.some((source) => source.includes(word.segment))) continue;
    if (!discuss || !sharedSubject(word.segment, originals)) return false;
  }
  return true;
}

function mentions(clause: string, source: string) {
  const fragment = normalized(source).replace(conversation, " ");
  return fragment.split(/[^\p{L}\p{N}]+/u).some((term) => {
    for (let index = 0; index < term.length - 1; index++)
      if (normalized(clause).includes(term.slice(index, index + 2))) return true;
    return false;
  });
}

function preservesClaim(clause: string, source: string) {
  if (/[我你您](?:团队|队友|其他人|小组|同事|伙伴)/u.test(clause)) return false;
  if (nonPersonal.test(source) && !nonPersonal.test(clause)) return false;
  if (uncertain.test(source) && !clause.includes(source.replace(/^我/u, ""))) return false;
  if ((source.match(limits) ?? []).some((word) => !clause.includes(word))) return false;
  if (capability.test(source) && !capability.test(clause)) return false;
  if (completed.test(clause) && !completed.test(source)) return false;
  return true;
}

function describes(clause: string, source: string) {
  if (!mentions(clause, source) || !preservesClaim(clause, source)) return false;
  if (clause.includes(source)) return supported(clause, [source], false);
  return source
    .split(/[。！？!；;，,]/u)
    .some(
      (part) =>
        preservesPolarity(clause, part) &&
        preservesClaim(clause, part) &&
        supported(clause, [part], false),
    );
}

function preservesPolarity(clause: string, source: string) {
  if (!/不|没|未|并非|尚非|并无|否认|从无|无意|想|希望|计划|打算|准备/u.test(source)) return true;
  // 否定跟着它修饰的整段原话走，不能只保留一个否定字再改换对象。
  const simplify = (line: string) => line.replace(/^我/u, "").replace(/掉/gu, "");
  return simplify(clause).includes(simplify(source));
}

type Actor = "mine" | "theirs";

// 只有不含动作、数字和成果的补充描述才可借用双方共有的上下文名词。
// 首尾须能对齐同一条原话，不能把另一方独有的整句移到自己的介绍里。
function detail(clause: string, source: string, all: string[]) {
  if (
    speaker(clause) ||
    completed.test(clause) ||
    clause.match(numbers) ||
    !preservesClaim(clause, source)
  )
    return false;
  const parts = clause.replace(conversation, " ").trim();
  if (parts.length < 6 || !supported(clause, all, false)) return false;
  return source
    .split(/[。！？!；;，,]/u)
    .some(
      (part) =>
        preservesPolarity(clause, part) &&
        part.startsWith(parts.slice(0, 2)) &&
        part.endsWith(parts.slice(-2)),
    );
}

function statementMatches(
  statement: string,
  actor: Actor | undefined,
  draft: ApplicationDraft,
  topic: ApplicationTopic["need_by"],
) {
  if (!statement.replace(conversation, "").trim()) return "empty";
  if (!actor) return;
  const source = draft[actor];
  if (describes(statement, source) || detail(statement, source, [draft.mine, draft.theirs]))
    return "fact";
  const need = actor === topic && draft.need;
  if (need && /找|想|请|需要|缺|希望/u.test(statement) && describes(statement, need)) return "need";
}

function speaker(clause: string) {
  const line = clause.replace(/^我(?:看到|看了|读到|留意到|注意到|看见|看)(?=[你您])/u, "");
  const actor = /[我你您]/u.exec(line)?.[0];
  return actor === "我" ? "mine" : actor ? "theirs" : undefined;
}

function specificAsk(clause: string, sources: string[]) {
  if (sources.some((source) => mentions(clause, source))) return true;
  if (/怎么|怎样|如何|试试|一起试|看看|(?:看|听|读|试)一(?:下|段|遍|眼|句)/u.test(clause))
    return true;
  const words = clause.replace(conversation, " ");
  return (
    /聊|讨论|交流|探讨/u.test(clause) &&
    [...tokenizer.segment(words)].some(({ segment }) => sharedSubject(segment, sources))
  );
}

function backed(draft: ApplicationDraft, topic: ApplicationTopic["need_by"]) {
  const { message, mine, theirs, need } = draft;
  const all = need ? [mine, theirs, need] : [mine, theirs];
  if (need && !mentions(message, need)) return false;
  if (practice.test(message) && !canAskDraftExperience(theirs)) return false;
  let aboutMe = false;
  let aboutYou = false;
  let invitation = false;
  let actor: Actor | undefined;
  const body = message.replace(/^(?:你好|您好|嗨|哈喽)/u, "");
  const clauses = body.match(/(?:「[^」]*」|[^。！？!；;，,「])+/gu) ?? [];
  for (const clause of clauses) {
    const asking = request.exec(clause);
    const statement = asking ? clause.slice(0, asking.index) : clause;
    actor = speaker(statement) ?? actor;
    const match = statementMatches(statement, actor, draft, topic);
    if (!match) return false;
    if (actor === "mine" && match === "fact") aboutMe = true;
    if (actor === "theirs" && match !== "empty") aboutYou = true;
    if (asking) {
      const proposal = clause.slice(asking.index);
      if (!supported(proposal, all, true)) return false;
      if (specificAsk(clause, all)) invitation = true;
    }
  }
  return aboutMe && aboutYou && invitation;
}

export function validMessage(draft: ApplicationDraft, topic?: ApplicationTopic["need_by"]) {
  const { message } = draft;
  return isDraftSource(message) && redactMaterial(message) === message && backed(draft, topic);
}
