import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveIcon } from "../src/parts";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const body = css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("缩放规则：任何屏幕宽度下图文相对位置一致", () => {
  it("样式里没有按宽度换版的 @media / @container 条件", () => {
    expect(body).not.toMatch(/@media\s*\(\s*(min|max)-width/);
    expect(body).not.toMatch(/@container/);
  });
  it("不用 clamp() 和 vw 做尺寸（会让比例随屏宽变化）", () => {
    expect(body).not.toMatch(/clamp\(/);
    expect(body).not.toMatch(/\d\s*vw\b/);
  });
  it("长度都用 --u 单位（仅 1px 的细线除外）", () => {
    const stray = body.match(/(?<![\w.-])(?!1px)\d+(\.\d+)?px\b/g) ?? [];
    // 唯一允许直接写 px 的地方是 --u 的定义（min(1px, …)）
    expect(stray).toEqual([]);
  });
});

describe("图标按名字解析（lucide 全量 + 中文关键词）", () => {
  it("认识常见爱好和平台，不再统一退成星花", () => {
    const names = ["骑行", "黑胶", "露营", "咖啡", "github", "cooking-pot", "小红书"];
    const icons = names.map((n) => resolveIcon(n));
    expect(new Set(icons).size).toBe(names.length);
  });
  it("不认识的名字稳定地落到同一个中性图标", () => {
    expect(resolveIcon("某个冷门爱好")).toBe(resolveIcon("某个冷门爱好"));
  });
});
