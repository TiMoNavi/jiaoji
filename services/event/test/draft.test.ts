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

it.each([undefined, "", "  ", null])(
  "仅有标题，简介缺失或为空（%s）不能当成功",
  async (description) => {
    const run = drafter(JSON.stringify({ title: "纸桥", description }));
    await expect(run("办一场纸桥交流会")).rejects.toMatchObject({ code: "upstream_failed" });
  },
);

it("模型额外承诺时只允许照录本人明确的办场原句，不能包含隐私或未核实内容", async () => {
  const run = drafter(JSON.stringify({ title: "纸桥交流会", description: "提供食宿，举办两天。" }));
  const result = await run("办一场纸桥交流会，联系我 13800000000");
  expect(result.description).toBe("办一场纸桥交流会");
  await expect(run("办一场纸桥交流会，如果场地能批下来")).rejects.toMatchObject({
    code: "upstream_failed",
  });
  await expect(run("这句只给你看，别写到页面")).rejects.toMatchObject({ code: "upstream_failed" });
  await expect(run("办一场，联系人和密码不公开")).rejects.toMatchObject({
    code: "upstream_failed",
  });
});
