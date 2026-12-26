import { expect, it } from "vitest";
import { createModelDrafter } from "../src/draft";

function drafter(reply: string, onSend: (text: string) => void = () => {}) {
  return createModelDrafter({
    baseUrl: "https://example.invalid/v1/",
    model: "deepseek-flash",
    key: "",
    async request(_url, options) {
      onSend(String(options?.body));
      return Response.json({ choices: [{ message: { content: reply } }] });
    },
  });
}
it("起草时去掉联系方式，返回时清洗空关键词和未知模板", async () => {
  const suggestion = {
    title: "  小小展览 ",
    description: "交流手绘",
    kind: "unknown",
    keywords: ["墨水", "", "裁纸"],
  };
  const draft = drafter(JSON.stringify(suggestion), (body) => {
    expect(body).toContain("周末");
    expect(body).not.toContain("demo@example.com");
  });
  await expect(draft("周末展，demo@example.com")).resolves.toMatchObject({
    title: "小小展览",
    kind: "custom",
    keywords: ["墨水", "裁纸"],
  });
});
it("不能用残缺文案替主办方提交", async () => {
  await expect(drafter("{}")("手作交流")).rejects.toThrow(/重试或直接自己填/);
});
