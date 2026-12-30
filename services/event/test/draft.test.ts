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

it("兼容建场明确要求非空标题和简介，结构示范只有文案字符串且不预填未经确认的事实", async () => {
  const idea =
    "想办一场纸艺交流夜。活动名：星灯工坊。一句话介绍：把夜空折进纸灯。活动简介：带一张彩纸来，和大家一起折一盏星星灯。关键词：纸艺、星灯、交流。";
  const reply = {
    title: "星灯工坊",
    description: "带一张彩纸来，和大家一起折一盏星星灯。",
    keywords: "纸艺、星灯、交流",
  };
  let system = "";
  const run = drafter(JSON.stringify(reply), (body) => {
    system = String(JSON.parse(body).messages[0].content);
  });
  const result = await run(idea);
  expect(result.description).toBe(reply.description);
  expect(result.keywords).toEqual(["纸艺", "星灯", "交流"]);
  expect(system).toContain("title、description");
  expect(system).toContain("值只能是字符串");
  expect(system).toContain("description，活动简介，必填");
  const example = JSON.parse(system.split("\n").at(-1)!);
  expect(Object.keys(example).sort()).toEqual([
    "audience",
    "description",
    "keywords",
    "kind",
    "subtitle",
    "title",
  ]);
  expect(Object.values(example).every((value) => typeof value === "string")).toBe(true);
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

it("只有明确活动名时，兼容文案用本人给的名称，三屏不填介绍和其他细节", async () => {
  const run = drafter(
    JSON.stringify({ title: "星湾折纸夜", description: "提供晚餐，邀请五位专家。" }),
  );
  const result = await run("名称：星湾折纸夜");
  expect(result.fill).toEqual({ title: "星湾折纸夜" });
  expect(result.description).toBe("星湾折纸夜");
});
