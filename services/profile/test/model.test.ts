import { expect, it } from "vitest";
import { containsContact, quoteIsVerbatim } from "../src/model";

it("引用允许不同排版，不能把两份资料拼成一句话", () => {
  expect(quoteIsVerbatim("Ｗｅｂ，设计", ["我做 web 设计。"])).toBe(true);
  expect(quoteIsVerbatim("网页设计", ["网页", "设计"])).toBe(false);
  expect(quoteIsVerbatim("。", ["网页"])).toBe(false);
});
it("嵌套的内容也检查联系方式", () => {
  expect(containsContact({ projects: [{ summary: "请写信至 demo@example.com" }] })).toBe(true);
  expect(containsContact({ projects: [{ summary: "周末在做木工" }] })).toBe(false);
});
