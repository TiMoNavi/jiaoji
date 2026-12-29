const eventFactQuestion =
  /(?:活动|这场|本场).{0,16}(?:时间|日期|什么时候|几点|几号|开始|结束|地点|在哪|简介|报名人数|多少人)|(?:报名|参加|参与).{0,8}(?:人数|情况|多少人|几人|几个)|(?:多少人|几人|几个人).{0,8}(?:报名|参加|加入)|\b(?:when|what time|date|where|how many|number of).{0,30}\b(?:event|meetup|registered|registrations|joined|participants)\b/iu;

/** 判断找人对话中的当前活动事实问题，仅用于给模型补充工具调用指引。 */
/** 问的是现场某个板块，要查对应的 activity.* 工具，不是活动的基本信息 */
const boardQuestion =
  /日程|环节|分享|开幕|闭幕|组队|队伍|项目|比赛|评审|投票|名次|打卡|任务|抽奖|签到|主办方|找人|会什么|能力|技能|对照|分布|图表/u;

const countedSkill =
  /(?:多少|几)(?:个?人|名|位)(?:成员|参与者|朋友)?(?:写[了过]|提(?:及|到|过)|做[过了]|会(?!来|去|参加|报名|到场|出席|加入)|能做|擅长|熟悉|掌握)|(?:写[了过]|提[及到过]|擅长|熟悉|会(?!来|去|参加|报名|到场|出席|加入)|做[过了]).{1,36}(?:多少|几)(?:个人|位|人)/u;

export function skillCountQuestion(text: string) {
  const prompt = text.replace(/\s+/gu, "");
  if (/会有(?:多少|几)(?:个?人|名|位)/u.test(prompt)) return false;
  if (
    /(?:多少|几)(?:个?人|名|位)(?:会|已|来|能)?(?:报名|参加|加入|出席|到场)|(?:报名|参加|活动|大会|这场|本场)(?:会)?有(?:多少|几)(?:个?人|名|位)(?:[？，。?!]|$)/u.test(
      prompt,
    )
  )
    return false;
  return (
    countedSkill.test(prompt) ||
    (!boardQuestion.test(prompt) &&
      /(?:全场|本场|这场)(?!报名|参加|活动|会有)[\p{L}]{2,18}有(?:多少|几)个?人/u.test(prompt))
  );
}

export function isEventFactQuestion(question: string) {
  return (
    (eventFactQuestion.test(question) ||
      /(?:有没有|有无|还有)人(?:报名|参加|加入)/u.test(question)) &&
    !boardQuestion.test(question) &&
    !skillCountQuestion(question)
  );
}
