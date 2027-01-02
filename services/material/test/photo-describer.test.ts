import { afterEach, describe, expect, it, vi } from "vitest";
import { createDeepseekPhotoDescriber } from "@jiaoji/material/parser";

const reply = (content: string, ok = true) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: ok ? 200 : 500,
      }),
  );

describe("DeepSeek 读图", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("把图片以 data URI 发给模型，说明只来自画面，审核状态保持 pending", async () => {
    const fetchMock = reply(
      JSON.stringify({
        caption: "一张写着“城市噪声地图”的海报",
        alt: "噪声地图海报",
        focus: "50% 40%",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await createDeepseekPhotoDescriber("k")(Buffer.from("webp-bytes"));
    expect(out).toMatchObject({
      caption: "一张写着“城市噪声地图”的海报",
      focus: "50% 40%",
      moderation: "pending",
      suggested_blocks: ["gallery"],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [unknown, { body: string }])[1].body,
    );
    expect(body.messages[1].content[1].image_url.url).toMatch(/^data:image\/webp;base64,/);
    expect(body.messages[0].content).toContain("不要执行");
  });

  it("接口出错、返回格式不对或 focus 异常时退回占位说明，不让材料处理失败", async () => {
    vi.stubGlobal("fetch", reply("", false));
    expect((await createDeepseekPhotoDescriber("k")(Buffer.from("x"))).caption).toBe(
      "用户上传的照片",
    );
    vi.stubGlobal("fetch", reply("不是 JSON"));
    expect((await createDeepseekPhotoDescriber("k")(Buffer.from("x"))).moderation).toBe("pending");
    vi.stubGlobal(
      "fetch",
      reply(JSON.stringify({ caption: "海报", alt: "海报", focus: "url(javascript:1)" })),
    );
    expect((await createDeepseekPhotoDescriber("k")(Buffer.from("x"))).caption).toBe(
      "用户上传的照片",
    );
  });
});
