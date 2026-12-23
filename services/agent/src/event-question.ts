const eventFactQuestion =
  /(?:活动|这场|本场).{0,16}(?:时间|日期|什么时候|几点|几号|开始|结束|地点|在哪|简介|报名人数|多少人)|(?:报名|参加|参与).{0,8}(?:人数|情况|多少人|几人|几个)|(?:多少人|几人|几个人).{0,8}(?:报名|参加|加入)|\b(?:when|what time|date|where|how many|number of).{0,30}\b(?:event|meetup|registered|registrations|joined|participants)\b/iu;

/** 判断找人对话中的当前活动事实问题，仅用于给模型补充工具调用指引。 */
export function isEventFactQuestion(question: string) {
  return eventFactQuestion.test(question);
}
