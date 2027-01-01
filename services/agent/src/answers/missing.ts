import { isEventFactQuestion } from "../event-question";

const findResponses = {
  clarify: "你想找人聊点什么，还是一起做点什么？说具体一点，我好帮你找。",
  unavailable: "刚才没查成，过一会儿再让我找一次吧。",
  none: "现在还没有人开放推荐，可能大家还在填画像。晚点再来找我看看。",
  empty: "这场还没看到正好合适的人。要不换个说法，或者说说你最想解决的那一件事？",
};

/** 核对助手需要知道这一轮为什么没有人物资料，不交给用户看。 */
export const situations: Record<MissingPeople, string> = {
  clarify: "需求还不清楚，正在问用户一个问题，还没有找人",
  unavailable: "这次没查成，不能说成没有这样的人",
  none: "这场还没有人开放推荐，不等于没人报名",
  empty: "有人开放推荐，但没有人写到用户要的经历",
};
export const applied = "用户要认识的那一位，申请窗这一轮已经打开，申请还没有发出。";
export const earlier =
  "这一轮没有重新查人物资料。facts 是最近一批推荐过的人，可以照着说，不在里面的人和经历不能说。日程、地点、吃饭这类活动安排是前面几轮查过的，放行";

export type MissingPeople = keyof typeof findResponses;

// 保留缺少人选的原因，不记录上游返回的自由文本或成员资料。
export function missingPeople(
  name: string,
  output?: { ok: boolean; text: string },
): MissingPeople | undefined {
  if (name !== "match.find") return;
  if (!output?.ok) return "unavailable";
  const result = JSON.parse(output.text);
  if (result?.status === "clarify") return "clarify";
  if (result?.status === "empty") {
    if (result.matchable_profile_count === 0) return "none";
    const retry =
      typeof result.empty_reason === "string" && result.empty_reason.includes("暂时无法核对");
    return retry ? "unavailable" : "empty";
  }
  if (!result?.conclusion) return "unavailable";
}

export function noPeople(reason: MissingPeople) {
  return findResponses[reason] ?? findResponses.unavailable;
}

// 没拿到本轮图表时只放行单纯的拒绝或澄清，不能凭“无法”“请问”等词放行整段断言。
export function plainChartMessage(text: string) {
  return (
    /^(?:本场|这次|现在|我)?(?:暂时|目前|尚)?(?:暂未|未|还没|无法|不能|没有权限)(?:为你)?(?:开放|展示|生成|查看|绘制|提供)?(?:个人|全场|双方)?(?:能力|技能|对照)?图表?(?:，请稍后重试)?[。！]?$/u.test(
      text,
    ) ||
    /^(?:请问)?(?:你)?(?:需要我为你|想|要)?(?:查看|生成|看|展示)?哪(?:一)?(?:位|种)(?:的)?(?:个人|全场|双方)?(?:图表|图|能力图|技能图|对照图)[？?]$/u.test(
      text,
    )
  );
}

const seeking =
  /(?:帮(?:我)?|想|能否|可以)?找(?:人|位|个|一|些|会|有|能|擅长|做过|伙伴|搭档|队友|朋友|同伴|同学|懂|负责)|(?:找|认识|推荐|介绍).{1,28}(?:人|朋友|伙伴|搭子|同行|同伴|同学|老师|队友|搭档|师)|想认识|谁(?:能|会|擅长|做过)|有没有人|换一批/u;
const implied =
  /(?:找|推荐|介绍|认识)(?:一|几|两|些|个|位|名|擅长|会|做过|有经验)|有(?:没有)?(?:做过|会|懂|擅长|熟悉|能帮|能做|能教|负责).{1,30}的(?:人|吗|朋友|伙伴|同学|同伴|师|嘛|[?？]|$)/u;

function anonymousQuestion(answer: string) {
  if (!/[?？]$/u.test(answer) || !/(?:哪|什么|怎样|如何|还是)/u.test(answer)) return false;
  const remaining = answer.replace(
    /请问|可以|能否|请|你|您|希望|需要|想|找|认识|帮忙|对方|人|擅长|做|什么|哪|类|种|个|样|方面|问题|方向|技能|经验|的|比较|更|交流|具体|说说|解决|一下|[?？\s]/gu,
    "",
  );
  return !remaining;
}

export function missingReply(text: string) {
  if (/[?？]$/u.test(text.trim())) return noPeople("clarify");
  return "这个我刚才没弄准，你再问我一次？";
}

// 问法可以省略“人”甚至只说一个职业。没有姓名或经历的来源时，回答本身也必须检查。
const personalClaim =
  /[\p{L}\p{N}]{1,24}(?:做[过了]|负责|组织[过了]|参与[过了]|擅长|熟悉|写过|掌握|设计过|开发过|调[试过]|会(?!在|来|去|于|后|前|有|场|面|把|开始|结束|议|员|话|务|安排|公布|进行|举行|开放|提供)|懂|能帮)|(?:先看|先找|推荐你|建议找|比较接近|值得先聊)[\p{L}\p{N}]+/u;

export function needsProof(
  question: string,
  answer: string,
  access = { people: false, activity: false },
) {
  const text = answer.trim();
  if (anonymousQuestion(text) || plainChartMessage(text)) return false;
  const speaker =
    access.activity && /谁(?:会|来|将|要)?(?:主讲|主持|分享|发言|致辞|上台|负责)/u.test(question);
  // “大会”的会是名词，图例解释的“做过”也不属于人物断言。
  const description = text
    .replace(/\s+/gu, "")
    .replace(/大会|晚会|例会|聚会|参会/gu, "")
    .replace(
      /(?:实心|空心)(?:格|标记|点)?(?:代表|表示|指|是)(?:有)?(?:亲手|实际)?做过的(?:记录|事情|事|经历)/gu,
      "",
    );
  if (!access.people && !speaker && personalClaim.test(description)) return true;
  const known =
    /第\s*[0-9一二两三四五六]+\s*(?:位|个)|申请|候选夹|标记|收藏|对方|这位|打开主页/u.test(
      question,
    );
  if (
    (seeking.test(question) || implied.test(question)) &&
    !speaker &&
    !access.people &&
    !known &&
    !isEventFactQuestion(question)
  )
    return true;
  if (
    /(?:先看|先找|先认识|推荐你|建议找|比较接近).{0,16}(?:写过|做过|提到|TA)|(?:做过|会|擅长|熟悉).{1,26}的(?:有|共|是|只有)?[0-9零〇一二两三四五六七八九十百千]+[人位]/iu.test(
      text.replace(/\s+/gu, ""),
    )
  )
    return true;
  return /[0-9零〇一二两三四五六七八九十百千]+\s*(?:人|位(?:成员|朋友|参与者)?)\s*(?:写[过了]|提[到过]|做[过了]|会|擅长|掌握|熟悉|能帮)|(?:依据|自述|做过的事|实作经历)\s*(?:有|共)?\s*[0-9零〇一二两三四五六七八九十百千]+\s*条/u.test(
    text.normalize("NFKC"),
  );
}
