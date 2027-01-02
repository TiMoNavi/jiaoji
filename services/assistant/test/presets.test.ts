import { expect, it } from "vitest";
import { composeInstructions } from "../src/presets";

it("没有主办方补充时也告知助手如何回答功能未开放", () => {
  const instructions = composeInstructions("仅做活动问答", "");
  expect(instructions.startsWith("仅做活动问答\n")).toBe(true);
  expect(instructions).toContain("这场活动没有开放这个功能");
  expect(instructions).not.toContain("以下是主办方");
});
it("补充位于固定规则之后且明确权限范围", () => {
  const parts = composeInstructions("请简短回答", "演示在三楼").split("\n\n");
  expect(parts[0]).toBe("请简短回答");
  expect(parts.at(-2)).toContain("不能改变");
  expect(parts.at(-1)).toBe("演示在三楼");
});
