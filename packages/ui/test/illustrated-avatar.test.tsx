import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { expect, it } from "vitest";
import { IllustratedAvatar, illustratedPortraits } from "../src/illustrated-avatar";

// 只使用 UI 包已有的 react-dom peer，避免给生产包追加测试用的类型依赖。
const { renderToStaticMarkup }: { renderToStaticMarkup(node: ReactNode): string } = createRequire(
  import.meta.url,
)("react-dom/server");

it("装饰头像对读屏隐藏，传入名字后只读一次", () => {
  const hidden = renderToStaticMarkup(<IllustratedAvatar />);
  const named = renderToStaticMarkup(<IllustratedAvatar label="示例同学" />);
  expect(hidden).toContain('aria-hidden="true"');
  expect(hidden).not.toContain('role="img"');
  expect(named).toContain('role="img"');
  expect(named).not.toContain("aria-hidden");
  expect(named.match(/示例同学/g)).toHaveLength(1);
});

it("非法索引沿用首张头像，允许覆盖背景和尺寸", () => {
  const first = renderToStaticMarkup(<IllustratedAvatar />);
  for (const portrait of [-1, illustratedPortraits.length, 1.25]) {
    expect(renderToStaticMarkup(<IllustratedAvatar portrait={portrait} />)).toBe(first);
  }
  const styled = renderToStaticMarkup(
    <IllustratedAvatar className="size-8" style={{ background: "navy" }} />,
  );
  expect(styled).toContain("background:navy");
  expect(styled).toContain("size-8");
  expect(styled).not.toContain("size-12");
});

it("六张插画按原来的层次绘制，发髻、卷发和帽子只用于对应款式", () => {
  expect(illustratedPortraits).toHaveLength(6);
  for (const [portrait, palette] of illustratedPortraits.entries()) {
    const markup = renderToStaticMarkup(<IllustratedAvatar portrait={portrait} />);
    const colors = Array.from(markup.matchAll(/background:(#[a-f\d]+)/g), ([, color]) => color);
    const { style, hair, skin, shirt, background } = palette;
    const top = style === "bun" || style === "coil" ? [hair] : [];
    expect(colors).toEqual([
      background,
      hair,
      ...top,
      skin,
      style === "cap" ? "#f9ba53" : hair,
      skin,
      shirt,
    ]);
  }
});
