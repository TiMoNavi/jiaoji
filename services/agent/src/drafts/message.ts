import {
  canAskDraftExperience,
  canPrefixFirstPerson,
  isDraftSource,
  type ApplicationDraft,
} from "@jiaoji/schema";
import { redactMaterial } from "@jiaoji/server";

const greeting = /^(?:你好|嗨|您好|很高兴认识你)[，！,!\s]*/u;
const bridge =
  /^[。，！,!\s]*(?:我)?(?:看到|读到|留意到|注意到|看了)你(?:的|说|写|提到|写到|分享|介绍)(?:过|的|了)?[：:，,\s]*[「“《]?$/u;
const invitation =
  /^(?:我)?(?:想|希望|很想|想要|想来|可以|方便|能否|有机会想)(?:能|能否|可以)?(?:跟你|和你|向你|与你|请你|互相|一起)?(?:聊聊|交流|请教|探讨|认识|听听|取经)(?:一下|你|这件事|这个话题|这方面的经验|你的经验|具体做法)?(?:吗|呢|呀|吧)?[？。！!?]?$/u;

const ask =
  /^(?:我)?(?:想|希望|很想|想要|能否|方便|可以)?(?:向你|跟你|和你)?(?:请教|问问|聊聊|交流|请问|问|听听)(?:你)?(?:一下)?[，。：,:]?/u;
const question =
  /^(?:你)?(?:当时|平时|通常|一般|最初|具体)?(?:是|会|要)?(?:怎么|如何|怎样)(?:做|处理|入手|考虑|开始|选择|安排|解决|改进|实现|设计|取舍|判断|推进|测试|优化)(?:的|呢|的呢|呀|吗)?[？?]$/u;

function groundedQuestion(text: string, source: string) {
  const words = text.replace(ask, "");
  if (question.test(words)) return true;
  // 问题的主题必须出自对方同一句原话，不接受独立生成的资历、判断或承诺。
  const prefix = words.replace(/^(?:关于|对于|在)?[「“《]?/u, "");
  for (let end = 2; end <= Math.min(prefix.length, 14); end++) {
    const topic = prefix.slice(0, end);
    if (!/^[\p{L}\p{N} ]+$/u.test(topic) || !source.includes(topic)) continue;
    const rest = prefix
      .slice(end)
      .replace(/^[」”》]?(?:这一块|这块|这部分|方面|上|时)?[，,:：]?/u, "");
    if (question.test(rest)) return true;
  }
  return false;
}

function validLink(after: string, theirs: string) {
  const index = after.indexOf(theirs);
  if (index < 0 || !bridge.test(after.slice(0, index))) return false;
  const ending = after.slice(index + theirs.length).replace(/^[」”》]?[，。！,!\s]*/u, "");
  if (!canAskDraftExperience(theirs))
    return invitation.test(ending) && !/(?:请教|取经|经验|做法)/u.test(ending);
  return invitation.test(ending) || groundedQuestion(ending, theirs);
}

export function validMessage({ message, mine, theirs }: ApplicationDraft) {
  if (!isDraftSource(message) || redactMaterial(message) !== message) return false;
  const content = message.replace(greeting, "");
  if (content === message) return false;
  const forms = [mine];
  if (canPrefixFirstPerson(mine)) forms.push("我" + mine);
  return forms.some(
    (line) => content.startsWith(line) && validLink(content.slice(line.length), theirs),
  );
}
