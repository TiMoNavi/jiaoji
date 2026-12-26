import { describe, expect, it } from "vitest";
import { AssistantOutputFilter, sanitizeAssistantOutput } from "@jiaoji/agent/output";

describe("assistant output filtering", () => {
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
