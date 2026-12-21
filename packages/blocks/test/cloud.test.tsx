import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileData } from "@jiaoji/schema";
import { ProfilePage, sampleProfile } from "../src";

const words = (block: string, role: string, list: string[]) =>
  list.map((w) => ({ block, role, text: w, data: { word: w } }));

const page = (type: string, variant: string | undefined, seeds: ReturnType<typeof words>) =>
  renderToStaticMarkup(
    <ProfilePage profile={ProfileData.parse(sampleProfile("t", type, variant, seeds))} />,
  );

describe("词块（原型的 cloud-block）", () => {
  it("3–5 个词排成词块：个数对应 tile，拼法按个数选", () => {
    const pattern = {
      3: "trio",
      4: /mosaic-(person|people|topics|research)/,
      5: /mosaic-(product|design|engineering|operations)/,
    };
    for (const n of [3, 4, 5] as const) {
      const html = page(
        "strengths",
        "cloud",
        words(
          "strengths",
          "evidence",
          ["用户研究", "产品策略", "问题拆解", "团队协作", "原型验证"].slice(0, n),
        ),
      );
      expect(html).toContain('class="cloud-block cloud-sample"');
      expect(html.match(/class="tile tile-[a-e]"/g)).toHaveLength(n);
      const want = pattern[n];
      expect(typeof want === "string" ? html.includes(`mosaic-${want}`) : want.test(html)).toBe(
        true,
      );
    }
  });

  it("词块不再带 mosaic 类名：模板的 Gallup 马赛克样式会把整块左右翻转（原型里的缺陷）", () => {
    const html = page(
      "strengths",
      "cloud",
      words("strengths", "evidence", ["甲甲", "乙乙", "丙丙"]),
    );
    expect(html).toContain('class="word-cloud mosaic-trio"');
    expect(html).not.toMatch(/class="mosaic[ "]/);
  });

  it("不足 3 个词时退成标签行，不硬凑方块", () => {
    const html = page("traits", "cloud", words("traits", "style", ["愿意倾听", "好奇心强"]));
    expect(html).not.toContain("cloud-block");
    expect(html).toContain('class="tags"');
    expect(html).toContain("愿意倾听");
  });

  it("同一个积木每次排法一样（不随机）", () => {
    const seeds = words("strengths", "evidence", ["甲甲", "乙乙", "丙丙", "丁丁"]);
    expect(page("strengths", "cloud", seeds)).toBe(page("strengths", "cloud", seeds));
  });

  it("可以问我：每条都有短名且 3–5 条才排成词块，否则仍是列表", () => {
    const ask = (withTopic: boolean, n: number) =>
      page(
        "ask_me",
        undefined,
        Array.from({ length: n }, (_, i) => ({
          block: "ask_me",
          role: "interest",
          text: `q${i}`,
          data: { question: `问题 ${i}？`, ...(withTopic ? { topic: `话题${i}` } : {}) },
        })),
      );
    expect(ask(true, 4)).toContain("cloud-block");
    expect(ask(false, 4)).not.toContain("cloud-block");
    expect(ask(false, 4)).toContain("问题 0？");
    expect(ask(true, 2)).not.toContain("cloud-block");
  });
});
