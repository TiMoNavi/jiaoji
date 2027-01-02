import { describe, expect, it } from "vitest";
import { isEventFactQuestion } from "@jiaoji/agent/event-question";

describe("event fact question detection", () => {
  it.each([
    "这场活动什么时候开始？",
    "报名人数是多少？",
    "现在有几个人报名？",
    "活动地点在哪？",
    "What time does the event start?",
  ])("recognizes %s", (question) => expect(isEventFactQuestion(question)).toBe(true));

  it.each(["想认识做过硬件的产品经理", "帮我找一个周末能一起做原型的后端"])(
    "does not intercept people-finding request %s",
    (question) => expect(isEventFactQuestion(question)).toBe(false),
  );
});
