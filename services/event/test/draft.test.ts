import { expect, it } from "vitest";
import { createModelDrafter } from "../src/draft";

function drafter(reply: string, onSend: (body: string) => void = () => {}) {
  return createModelDrafter({
    baseUrl: "https://example.invalid/v1/",
    model: "deepseek-flash",
    key: "",
    clock: () => new Date("2027-01-01T09:00:00+08:00"),
    async request(_url, options) {
      onSend(String(options?.body));
      return Response.json({ choices: [{ message: { content: reply } }] });
    },
  });
}

it("老接口的其余文案留空，不另外编，类型跟着选中的模板", async () => {
  const reply = { title: "小小展览", type: "sharing_session", description: "带一张画来" };
  expect(await drafter(JSON.stringify(reply))("周末办个小展，带一张画来")).toEqual({
    fill: { title: "小小展览", template_id: "sharing_session", description: "带一张画来" },
    title: "小小展览",
    description: "带一张画来",
    subtitle: "",
    audience: "",
    keywords: [],
    kind: expect.any(String),
  });
});

it("联系方式不送给模型，只有联系方式时不起草", async () => {
  const sent: string[] = [];
  const run = drafter(JSON.stringify({ title: "手绘展" }), (body) => sent.push(body));
  await run("周末手绘展，demo@example.com，电话 13800000000");
  expect(sent[0]).toContain("周末手绘展");
  expect(sent[0]).not.toMatch(/demo@example|13800000000/u);
  await expect(run("13800000000")).rejects.toMatchObject({ code: "validation_failed" });
  expect(sent).toHaveLength(1);
});

it.each(["{}", "[]", "null", '{"title":""}', '{"type":"unknown"}'])(
  "没听出可填的内容就请本人说具体，不给空结果 %s",
  async (reply) => {
    await expect(drafter(reply)("手作交流")).rejects.toThrow(/直接自己填/u);
  },
);
