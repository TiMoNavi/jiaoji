import { describe, expect, it } from "vitest";
import {
  AssistantOutputFilter,
  conciseAnswer,
  conciseTurn,
  sanitizeAssistantOutput,
} from "@jiaoji/agent/output";

it.each(["people", "activity"])("%s 只在明确要求展开时放开字数", (module) => {
  for (const question of [
    "不要展开，一句话告诉我下个环节几点",
    "详细设计师是谁",
    "能否告诉我展开图在哪一页？",
    "能用一句话详细说明吗？",
    "不用说得更详细，简单回答。",
    "不要细讲",
    "别逐项介绍了",
    "Please don't elaborate.",
  ])
    expect(conciseTurn(module, question), question).toBe(true);
  for (const question of [
    "请细说",
    "请逐项说明",
    "请把日程展开讲讲",
    "可以详细一点吗？",
    "能详细介绍她做过的项目吗？",
    "Explain in detail.",
  ])
    expect(conciseTurn(module, question), question).toBe(false);
});

describe("assistant output filtering", () => {
  it("普通活动和找人的回答都限八十字，优先保留整句，明确要求细说或其他模块不限", () => {
    const long = "室内定位".repeat(35);
    for (const module of ["people", "activity"]) {
      expect(conciseTurn(module, "下一个环节几点？")).toBe(true);
      expect(conciseTurn(module, "请展开说说")).toBe(false);
    }
    expect(conciseTurn("profile", "说说我吧")).toBe(false);
    expect(conciseAnswer("下午三点开始。" + long)).toBe("下午三点开始。");
    expect(Array.from(conciseAnswer("🪁".repeat(160)))).toHaveLength(80);
    expect(conciseAnswer("九点见")).toBe("九点见");
  });
  it("removes the internal status from a complete reply", () => {
    expect(
      sanitizeAssistantOutput("好，我记下了。这一题先放下了，你已经往下聊了。接下来聊聊你的经历。"),
    ).toBe("好，我记下了。接下来聊聊你的经历。");
  });

  it("does not stream the status when it is split across chunks", () => {
    const filter = new AssistantOutputFilter();
    const output = [
      filter.push("好，我记下了。这一题先放下"),
      filter.push("了，你已经往下聊了。接下来聊聊你的经历。"),
      filter.flush(),
    ].join("");
    expect(output).toBe("好，我记下了。接下来聊聊你的经历。");
    expect(filter.result()).toBe(output);
  });

  it("drops a truncated internal status at the end of the stream", () => {
    const filter = new AssistantOutputFilter();
    const output = [
      filter.push("已保存。"),
      filter.push("这一题先放下了，你已"),
      filter.flush(),
    ].join("");
    expect(output).toBe("已保存。");
  });
});
